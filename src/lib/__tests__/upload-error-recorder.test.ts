/**
 * Server routes record upload errors in-process instead of calling
 * /api/upload-errors over HTTP. Recording never blocks or fails the request
 * that hit the error.
 */
jest.mock('@/utils/prismaDB', () => ({
  prisma: { uploadError: { create: jest.fn() } },
}));

import { prisma } from '@/utils/prismaDB';
import { recordUploadError, reportUploadError, UPLOAD_ERROR_LIMITS } from '@/lib/upload-error-recorder';
import { UploadErrorType, type UploadError } from '@/types/upload';

const createMock = (prisma as any).uploadError.create as jest.Mock;
const USER_ID = '11111111-1111-4111-8111-111111111111';

const makeError = (overrides: Partial<UploadError> = {}): UploadError => ({
  type: UploadErrorType.NETWORK_ERROR,
  message: 'Upload failed',
  userMessage: 'Please try again',
  details: { fileName: 'a.pdf' },
  retryable: true,
  correlationId: 'corr-1',
  timestamp: new Date('2026-12-22T10:00:00.000Z'),
  ...overrides,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  jest.clearAllMocks();
  createMock.mockResolvedValue({ id: 'error-1' });
});

describe('recordUploadError', () => {
  it('stores the report and returns its id', async () => {
    const record = await recordUploadError({
      correlationId: 'corr-1',
      errorType: 'NETWORK_ERROR',
      message: 'Upload failed',
      userMessage: 'Please try again',
      details: { fileName: 'a.pdf' },
      userId: USER_ID,
      timestamp: new Date('2026-12-22T10:00:00.000Z'),
      retryable: true,
    });

    expect(record).toEqual({ id: 'error-1' });
    expect(createMock).toHaveBeenCalledWith({
      data: {
        correlationId: 'corr-1',
        errorType: 'NETWORK_ERROR',
        message: 'Upload failed',
        userMessage: 'Please try again',
        details: JSON.stringify({ fileName: 'a.pdf' }),
        userId: USER_ID,
        timestamp: new Date('2026-12-22T10:00:00.000Z'),
        retryable: true,
        resolved: false,
      },
    });
  });

  it('caps every stored text field', async () => {
    await recordUploadError({
      correlationId: 'c'.repeat(500),
      errorType: 'e'.repeat(500),
      message: 'm'.repeat(5000),
      userMessage: 'u'.repeat(5000),
      details: { blob: 'd'.repeat(50000) },
    });

    const { data } = createMock.mock.calls[0][0];
    expect(data.correlationId).toHaveLength(UPLOAD_ERROR_LIMITS.correlationId);
    expect(data.errorType).toHaveLength(UPLOAD_ERROR_LIMITS.errorType);
    expect(data.message).toHaveLength(UPLOAD_ERROR_LIMITS.message);
    expect(data.userMessage).toHaveLength(UPLOAD_ERROR_LIMITS.userMessage);
    expect(data.details.length).toBeLessThanOrEqual(UPLOAD_ERROR_LIMITS.details);
  });

  it('stores no user when the id is not a uuid', async () => {
    await recordUploadError({
      correlationId: 'corr-1',
      errorType: 'NETWORK_ERROR',
      message: 'Upload failed',
      userId: 'anonymous',
    });
    expect(createMock.mock.calls[0][0].data.userId).toBeNull();
  });
});

describe('reportUploadError', () => {
  it('records the error without an HTTP request', async () => {
    const fetchSpy = jest.fn();
    const originalFetch = global.fetch;
    global.fetch = fetchSpy as unknown as typeof fetch;

    reportUploadError(makeError(), USER_ID);
    await flush();

    global.fetch = originalFetch;
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(createMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        correlationId: 'corr-1',
        errorType: UploadErrorType.NETWORK_ERROR,
        userId: USER_ID,
        retryable: true,
      }),
    });
  });

  it('skips errors that carry no correlation id', async () => {
    reportUploadError(makeError({ correlationId: undefined }));
    await flush();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('never throws when the record cannot be stored', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    createMock.mockRejectedValue(new Error('database unavailable'));

    expect(() => reportUploadError(makeError())).not.toThrow();
    await flush();

    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

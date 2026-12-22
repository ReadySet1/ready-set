/**
 * /api/upload-errors stores and lists upload error reports. Listing is for
 * staff (ADMIN / SUPER_ADMIN / HELPDESK) and returns at most 100 rows per
 * request. Reporting needs a signed-in caller and a validated, size-capped
 * body. Server routes record errors in-process (see upload-error-recorder).
 */
import { NextRequest, NextResponse } from 'next/server';

jest.mock('@/lib/auth-middleware', () => ({ withAuth: jest.fn() }));
jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    uploadError: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
  },
}));

import { withAuth } from '@/lib/auth-middleware';
import { prisma } from '@/utils/prismaDB';
import { GET, POST } from '@/app/api/upload-errors/route';

const mockedWithAuth = withAuth as jest.Mock;
const mockedPrisma = prisma as any;

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const URL = 'http://localhost:3000/api/upload-errors';
const STAFF = ['ADMIN', 'SUPER_ADMIN', 'HELPDESK'];

// Mirrors withAuth: 401 without a user, 403 when the role is not allowed.
const actAs = (type: string | null, id = USER_ID) =>
  mockedWithAuth.mockImplementation(async (_request: unknown, options: { allowedRoles?: string[] } = {}) => {
    if (!type) {
      return {
        success: false,
        response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
        context: {},
      };
    }
    const allowed = (options.allowedRoles ?? []).map((role) => role.toUpperCase());
    if (allowed.length > 0 && !allowed.includes(type.toUpperCase())) {
      return {
        success: false,
        response: NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }),
        context: {},
      };
    }
    return { success: true, context: { user: { id, email: 'u@rs.com', type } } };
  });

const get = (query = '') => new NextRequest(`${URL}${query}`);
const post = (body: unknown) =>
  new NextRequest(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const validReport = (overrides: Record<string, unknown> = {}) => ({
  correlationId: 'corr-1',
  errorType: 'NETWORK_ERROR',
  message: 'Upload failed',
  userMessage: 'Please try again',
  details: { fileName: 'a.pdf' },
  timestamp: '2026-12-22T10:00:00.000Z',
  retryable: true,
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockedPrisma.uploadError.create.mockResolvedValue({ id: 'error-1' });
  mockedPrisma.uploadError.findMany.mockResolvedValue([]);
  mockedPrisma.uploadError.count.mockResolvedValue(0);
  mockedPrisma.uploadError.findUnique.mockResolvedValue(null);
});

describe('GET /api/upload-errors', () => {
  it('answers 401 when nobody is signed in', async () => {
    actAs(null);
    const response = await GET(get());
    expect(response.status).toBe(401);
    expect(mockedPrisma.uploadError.findMany).not.toHaveBeenCalled();
    expect(mockedPrisma.uploadError.findUnique).not.toHaveBeenCalled();
  });

  it.each(['CLIENT', 'VENDOR', 'DRIVER'])('answers 403 for %s', async (role) => {
    actAs(role);
    const response = await GET(get('?correlationId=corr-1'));
    expect(response.status).toBe(403);
    expect(mockedPrisma.uploadError.findMany).not.toHaveBeenCalled();
    expect(mockedPrisma.uploadError.findUnique).not.toHaveBeenCalled();
  });

  it('requires a staff role through withAuth', async () => {
    actAs('ADMIN');
    await GET(get());
    expect(mockedWithAuth).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ allowedRoles: STAFF, requireAuth: true }),
    );
  });

  it.each(STAFF)('lists errors for %s', async (role) => {
    actAs(role);
    const response = await GET(get());
    expect(response.status).toBe(200);
    expect(mockedPrisma.uploadError.findMany).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['?limit=100000', 100, 0],
    ['?limit=101', 100, 0],
    ['?limit=25&offset=50', 25, 50],
    ['', 100, 0],
    ['?limit=0', 1, 0],
    ['?limit=-5&offset=-3', 1, 0],
    ['?limit=abc&offset=xyz', 100, 0],
  ])('pages %s as take=%i skip=%i', async (query, take, skip) => {
    actAs('ADMIN');
    const response = await GET(get(query));
    expect(response.status).toBe(200);
    expect(mockedPrisma.uploadError.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take, skip }),
    );
    const data = await response.json();
    expect(data.pagination.limit).toBe(take);
    expect(data.pagination.offset).toBe(skip);
  });
});

describe('POST /api/upload-errors', () => {
  it('answers 401 when nobody is signed in', async () => {
    actAs(null);
    const response = await POST(post(validReport()));
    expect(response.status).toBe(401);
    expect(mockedPrisma.uploadError.create).not.toHaveBeenCalled();
  });

  it.each(['CLIENT', 'DRIVER', 'ADMIN'])('stores a report from a signed-in %s', async (role) => {
    actAs(role);
    const response = await POST(post(validReport()));
    expect(response.status).toBe(200);
    expect(mockedPrisma.uploadError.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        correlationId: 'corr-1',
        errorType: 'NETWORK_ERROR',
        message: 'Upload failed',
        userMessage: 'Please try again',
        details: JSON.stringify({ fileName: 'a.pdf' }),
        userId: USER_ID,
        retryable: true,
        resolved: false,
      }),
    });
    expect(await response.json()).toEqual({ success: true, errorId: 'error-1', correlationId: 'corr-1' });
  });

  it('files a non-staff report under the caller, whatever userId the body carries', async () => {
    actAs('CLIENT');
    const response = await POST(post(validReport({ userId: OTHER_ID })));
    expect(response.status).toBe(200);
    expect(mockedPrisma.uploadError.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: USER_ID }),
    });
  });

  it('lets staff file a report for another user', async () => {
    actAs('HELPDESK');
    const response = await POST(post(validReport({ userId: OTHER_ID })));
    expect(response.status).toBe(200);
    expect(mockedPrisma.uploadError.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: OTHER_ID }),
    });
  });

  it.each([
    ['correlationId is missing', { correlationId: undefined }],
    ['errorType is missing', { errorType: undefined }],
    ['message is missing', { message: undefined }],
    ['correlationId is an object', { correlationId: { not: null } }],
    ['message is a number', { message: 5 }],
    ['userId is an object', { userId: { not: null } }],
    ['userId is not a uuid', { userId: 'someone' }],
    ['retryable is a string', { retryable: 'yes' }],
    ['timestamp is not a date', { timestamp: 'yesterday' }],
    ['correlationId is too long', { correlationId: 'c'.repeat(101) }],
    ['errorType is too long', { errorType: 'e'.repeat(101) }],
    ['message is too long', { message: 'm'.repeat(2001) }],
    ['userMessage is too long', { userMessage: 'u'.repeat(2001) }],
    ['details are too large', { details: { blob: 'd'.repeat(10001) } }],
  ])('answers 400 when %s', async (_label, overrides) => {
    actAs('CLIENT');
    const response = await POST(post(validReport(overrides)));
    expect(response.status).toBe(400);
    expect(mockedPrisma.uploadError.create).not.toHaveBeenCalled();
  });

  it('answers 400 when the body is not JSON', async () => {
    actAs('CLIENT');
    const response = await POST(post('not json{'));
    expect(response.status).toBe(400);
    expect(mockedPrisma.uploadError.create).not.toHaveBeenCalled();
  });

  it('accepts a report without the optional fields', async () => {
    actAs('CLIENT');
    const response = await POST(
      post({ correlationId: 'corr-2', errorType: 'UNKNOWN_ERROR', message: 'Something failed' }),
    );
    expect(response.status).toBe(200);
    expect(mockedPrisma.uploadError.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        correlationId: 'corr-2',
        userMessage: '',
        details: null,
        retryable: false,
        timestamp: expect.any(Date),
      }),
    });
  });
});

import { renderHook, act } from '@testing-library/react';

jest.mock('@/utils/supabase/client', () => ({ createClient: jest.fn() }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));

import { useJobApplicationUpload } from '../use-job-application-upload';

describe('useJobApplicationUpload deleteFile', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('sends the current upload token with the delete request', async () => {
    const { result, rerender } = renderHook(
      ({ uploadToken }) => useJobApplicationUpload({ entityType: 'job_application', uploadToken }),
      { initialProps: { uploadToken: null as string | null } },
    );
    rerender({ uploadToken: 'session-token' });

    await act(async () => {
      await result.current.deleteFile('file-1');
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/file-uploads');
    expect(init.method).toBe('DELETE');
    expect(init.headers['x-upload-token']).toBe('session-token');
    expect(JSON.parse(init.body)).toEqual({ fileId: 'file-1' });
  });

  it('omits the upload token header when there is no token', async () => {
    const { result } = renderHook(() =>
      useJobApplicationUpload({ entityType: 'job_application', uploadToken: null }),
    );

    await act(async () => {
      await result.current.deleteFile('file-1');
    });

    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('x-upload-token');
  });
});

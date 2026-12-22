import { NextRequest } from 'next/server';

jest.mock('@/lib/db/raw', () => ({
  __esModule: true,
  rawQuery: jest.fn(),
  rawExec: jest.fn(),
}));

jest.mock('@/lib/auth-middleware', () => ({ withAuth: jest.fn() }));

import { POST } from '@/app/api/tracking/test/route';
import { withAuth } from '@/lib/auth-middleware';
import { rawExec, rawQuery } from '@/lib/db/raw';

const mockWithAuth = withAuth as jest.Mock;
const mockRawQuery = rawQuery as jest.Mock;
const mockRawExec = rawExec as jest.Mock;

describe('POST /api/tracking/test', () => {
  // Raw queries bind strings as text; a parameter written to a uuid column
  // must carry ::uuid.
  describe('uuid parameters', () => {
    const DRIVER_ID = '44444444-4444-4444-4444-444444444444';

    beforeEach(() => {
      jest.clearAllMocks();
      mockWithAuth.mockResolvedValue({
        success: true,
        context: { user: { id: 'super-admin-1', type: 'SUPER_ADMIN' } },
      });
      mockRawQuery.mockResolvedValue([{ id: DRIVER_ID }]);
      mockRawExec.mockResolvedValue(1);
    });

    it('casts the driver id in the driver_locations INSERT', async () => {
      const request = new NextRequest('http://localhost:3000/api/tracking/test', {
        method: 'POST',
        body: JSON.stringify({ test_type: 'basic' }),
      });

      await POST(request);

      const insert = mockRawExec.mock.calls.find(
        ([sql]: [string]) => typeof sql === 'string' && sql.includes('INSERT INTO driver_locations')
      );
      expect(insert?.[0]).toMatch(/VALUES \(\$1::uuid, ST_SetSRID/);
      expect(insert?.[1]?.[0]).toBe(DRIVER_ID);
    });
  });
});

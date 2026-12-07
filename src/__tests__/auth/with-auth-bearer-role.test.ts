/**
 * withAuth with the real getUserRole: a request carrying only a Bearer token
 * (no session cookie) must still resolve the caller's role.
 */
import { NextRequest } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { prisma } from '@/utils/prismaDB';
import { withAuth } from '@/lib/auth-middleware';

// jest.setup.ts mocks @/lib/auth globally; use the real getUserRole here.
jest.mock('@/lib/auth', () => jest.requireActual('@/lib/auth'));

const mockedCreateClient = jest.mocked(createClient);
const findFirst = prisma.profile.findFirst as jest.Mock;

const USER_ID = '7d0b5c1e-2f3a-4b6c-9d8e-1a2b3c4d5e6f';

describe('withAuth with the real getUserRole', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('resolves the role for a Bearer-only request without a session cookie', async () => {
    const getUser = jest.fn().mockResolvedValue({
      data: { user: { id: USER_ID, email: 'driver@example.com' } },
      error: null,
    });
    // No `from`: the role must not be read through the cookie-bound client.
    mockedCreateClient.mockResolvedValue({ auth: { getUser } } as any);
    findFirst.mockResolvedValue({ type: 'DRIVER' });

    const request = new NextRequest(new URL('http://localhost:3000/api/test'), {
      headers: { authorization: 'Bearer token-abc' },
    });

    const result = await withAuth(request, { allowedRoles: ['DRIVER'] });

    expect(getUser).toHaveBeenCalledWith('token-abc');
    expect(result.success).toBe(true);
    expect(result.context.user.id).toBe(USER_ID);
    expect(result.context.user.type).toBe('DRIVER');
  });

  it('denies a Bearer-only request when the profile is missing', async () => {
    const getUser = jest.fn().mockResolvedValue({
      data: { user: { id: USER_ID, email: 'driver@example.com' } },
      error: null,
    });
    mockedCreateClient.mockResolvedValue({ auth: { getUser } } as any);
    findFirst.mockResolvedValue(null);

    const request = new NextRequest(new URL('http://localhost:3000/api/test'), {
      headers: { authorization: 'Bearer token-abc' },
    });

    const result = await withAuth(request, { allowedRoles: ['DRIVER'] });

    expect(result.success).toBe(false);
    expect(result.response?.status).toBe(403);
    await expect(result.response?.json()).resolves.toEqual({
      error: 'User role not found',
    });
  });
});

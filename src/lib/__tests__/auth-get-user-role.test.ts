import { createClient } from '@/utils/supabase/server';
import { prisma } from '@/utils/prismaDB';

jest.mock('@/utils/supabase/server', () => ({
  createClient: jest.fn(),
}));

// jest.setup.ts mocks @/lib/auth globally; this suite tests the real one.
const { getUserRole } = jest.requireActual<typeof import('@/lib/auth')>('@/lib/auth');

const mockedCreateClient = jest.mocked(createClient);
const findFirst = prisma.profile.findFirst as jest.Mock;

const USER_ID = '7d0b5c1e-2f3a-4b6c-9d8e-1a2b3c4d5e6f';

describe('getUserRole', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    // The role must come from the database, never from the cookie-bound
    // Supabase client (RLS) or from user-editable user_metadata.
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });

  it('returns the role from the profile', async () => {
    findFirst.mockResolvedValue({ type: 'SUPER_ADMIN' });

    await expect(getUserRole(USER_ID)).resolves.toBe('SUPER_ADMIN');
  });

  it('returns null when there is no profile', async () => {
    findFirst.mockResolvedValue(null);

    await expect(getUserRole(USER_ID)).resolves.toBeNull();
  });

  it('excludes soft-deleted profiles', async () => {
    // A soft-deleted profile is filtered out by the query, so Prisma returns null.
    findFirst.mockResolvedValue(null);

    await expect(getUserRole(USER_ID)).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: USER_ID, deletedAt: null },
      select: { type: true },
    });
  });

  it('returns null without throwing when Prisma fails', async () => {
    findFirst.mockRejectedValue(new Error('Error creating UUID, invalid character'));

    await expect(getUserRole('not-a-uuid')).resolves.toBeNull();
  });
});

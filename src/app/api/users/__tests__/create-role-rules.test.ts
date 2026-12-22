/**
 * POST /api/users creates an account only with a role the signed-in staff
 * member is allowed to grant.
 */
import { POST } from '../route';
import { createClient } from '@/utils/supabase/server';
import { prisma } from '@/utils/prismaDB';
import { createPostRequest } from '@/__tests__/helpers/api-test-helpers';

jest.mock('@/utils/supabase/server');
jest.mock('@/utils/prismaDB');
jest.mock('@/lib/rate-limiting', () => ({
  withRateLimit: jest.fn(() => jest.fn(async () => null)),
  RateLimitConfigs: { admin: {} },
}));

const profile = { findUnique: jest.fn(), create: jest.fn() };

function signInAs(actorType: string) {
  (createClient as jest.Mock).mockResolvedValue({
    auth: {
      getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'staff-1' } }, error: null }),
    },
    from: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { type: actorType }, error: null }),
    })),
  });
}

const createAs = (actorType: string, type: string) => {
  signInAs(actorType);
  return POST(
    createPostRequest(
      'http://localhost:3000/api/users',
      { email: 'new.person@example.com', type, status: 'PENDING' },
      { authorization: 'Bearer valid-token' }
    )
  );
};

describe('POST /api/users role rules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma as any).profile = profile;
    profile.findUnique.mockResolvedValue(null);
    profile.create.mockImplementation(async ({ data }: any) => ({ id: 'new-user-id', ...data }));
  });

  it.each([
    ['SUPER_ADMIN', 'SUPER_ADMIN'],
    ['SUPER_ADMIN', 'ADMIN'],
    ['ADMIN', 'HELPDESK'],
    ['ADMIN', 'CLIENT'],
    ['HELPDESK', 'DRIVER'],
    ['HELPDESK', 'vendor'],
  ])('%s creates a %s account', async (actorType, type) => {
    const response = await createAs(actorType, type);

    expect(response.status).toBe(201);
    expect(profile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: type.toUpperCase() }),
    });
  });

  it.each([
    ['ADMIN', 'ADMIN'],
    ['ADMIN', 'SUPER_ADMIN'],
    ['HELPDESK', 'HELPDESK'],
    ['HELPDESK', 'admin'],
    ['HELPDESK', 'SUPER_ADMIN'],
  ])('returns 403 and creates nothing when %s requests a %s account', async (actorType, type) => {
    const response = await createAs(actorType, type);

    expect(response.status).toBe(403);
    expect(profile.create).not.toHaveBeenCalled();
  });

  it('returns 400 for an unrecognised type', async () => {
    const response = await createAs('SUPER_ADMIN', 'owner');

    expect(response.status).toBe(400);
    expect(profile.create).not.toHaveBeenCalled();
  });
});

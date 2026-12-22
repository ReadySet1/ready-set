/**
 * PATCH and PUT /api/users/[userId] apply the role assignment rules to a
 * `type` sent in the body: an echo of the current role is a no-op, nobody
 * changes their own role, and staff change or create only roles they may grant.
 */
import { NextRequest } from 'next/server';
import { PATCH, PUT } from '../route';
import { prisma } from '@/utils/prismaDB';

const mockGetUser = jest.fn();

jest.mock('@/utils/supabase/server', () => ({
  createClient: jest.fn(async () => ({ auth: { getUser: mockGetUser } })),
  createAdminClient: jest.fn(async () => ({
    auth: { admin: { updateUserById: jest.fn().mockResolvedValue({ error: null }) } },
  })),
}));

jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    profile: {
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

jest.mock('@/services/userAuditService', () => {
  const UserAuditService: any = jest.fn().mockImplementation(() => ({
    createAuditEntry: jest.fn().mockResolvedValue(undefined),
  }));
  UserAuditService.sanitizeForAudit = jest.fn((value: unknown) => value);
  UserAuditService.getChangedFields = jest.fn(() => ({ before: {}, after: {} }));
  return { UserAuditService };
});

jest.mock('@/lib/profile/address', () => ({
  setProfileAddress: jest.fn().mockResolvedValue(undefined),
  getProfileAddress: jest.fn().mockResolvedValue(null),
}));

const mockPrisma = prisma as any;

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_ID = '22222222-2222-4222-8222-222222222222';

/** Seed the profiles the route looks up by id. */
function seedProfiles(profiles: Record<string, string>) {
  mockPrisma.profile.findUnique.mockImplementation(async ({ where }: any) => {
    const type = profiles[where.id];
    return type
      ? { id: where.id, type, deletedAt: null, status: 'ACTIVE', email: `${where.id}@example.com` }
      : null;
  });
}

function request(method: 'PATCH' | 'PUT', pathId: string, body: Record<string, unknown>) {
  return new NextRequest(`http://localhost:3000/api/users/${pathId}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const writtenData = () => mockPrisma.profile.update.mock.calls[0]?.[0]?.data;

beforeEach(() => {
  jest.clearAllMocks();
  mockGetUser.mockResolvedValue({ data: { user: { id: ACTOR_ID } }, error: null });
  mockPrisma.profile.update.mockImplementation(async ({ where, data }: any) => ({
    id: where.id,
    ...data,
  }));
  mockPrisma.profile.create.mockImplementation(async ({ data }: any) => ({
    id: TARGET_ID,
    ...data,
  }));
  mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockPrisma));
});

describe.each([
  ['PATCH', PATCH],
  ['PUT', PUT],
] as const)('%s /api/users/[userId] role rules', (method, handler) => {
  const update = (targetId: string, body: Record<string, unknown>) =>
    handler(request(method, targetId, { id: targetId, ...body }));

  describe('own profile', () => {
    it.each(['vendor', 'admin', 'super_admin'])(
      'returns 403 and writes nothing when a client sends type %s',
      async (type) => {
        seedProfiles({ [ACTOR_ID]: 'CLIENT' });

        const response = await update(ACTOR_ID, { name: 'Pat', type });

        expect(response.status).toBe(403);
        expect(mockPrisma.profile.update).not.toHaveBeenCalled();
      }
    );

    it('returns 403 when an admin sends a different type for their own profile', async () => {
      seedProfiles({ [ACTOR_ID]: 'ADMIN' });

      const response = await update(ACTOR_ID, { type: 'super_admin' });

      expect(response.status).toBe(403);
      expect(mockPrisma.profile.update).not.toHaveBeenCalled();
    });

    it('saves other fields when type echoes the current role', async () => {
      seedProfiles({ [ACTOR_ID]: 'CLIENT' });

      const response = await update(ACTOR_ID, { name: 'Pat', type: 'client' });

      expect(response.status).toBe(200);
      expect(writtenData()).toEqual(expect.objectContaining({ name: 'Pat' }));
      expect(writtenData()).not.toHaveProperty('type');
    });

    it('saves other fields when no type is sent', async () => {
      seedProfiles({ [ACTOR_ID]: 'DRIVER' });

      const response = await update(ACTOR_ID, { name: 'Pat' });

      expect(response.status).toBe(200);
      expect(writtenData()).not.toHaveProperty('type');
    });
  });

  describe('another account', () => {
    it.each([
      ['SUPER_ADMIN', 'CLIENT', 'admin', 'ADMIN'],
      ['SUPER_ADMIN', 'ADMIN', 'driver', 'DRIVER'],
      ['ADMIN', 'CLIENT', 'helpdesk', 'HELPDESK'],
      ['ADMIN', 'HELPDESK', 'driver', 'DRIVER'],
      ['HELPDESK', 'CLIENT', 'vendor', 'VENDOR'],
    ])('%s changes a %s account to %s', async (actorType, targetType, type, expectedType) => {
      seedProfiles({ [ACTOR_ID]: actorType, [TARGET_ID]: targetType });

      const response = await update(TARGET_ID, { type });

      expect(response.status).toBe(200);
      expect(writtenData()).toEqual(expect.objectContaining({ type: expectedType }));
    });

    it.each([
      ['ADMIN', 'CLIENT', 'admin'],
      ['ADMIN', 'CLIENT', 'super_admin'],
      ['ADMIN', 'ADMIN', 'client'],
      ['ADMIN', 'SUPER_ADMIN', 'client'],
      ['HELPDESK', 'CLIENT', 'helpdesk'],
      ['HELPDESK', 'CLIENT', 'admin'],
      ['HELPDESK', 'HELPDESK', 'client'],
      ['HELPDESK', 'ADMIN', 'client'],
    ])(
      'returns 403 and writes nothing when %s changes a %s account to %s',
      async (actorType, targetType, type) => {
        seedProfiles({ [ACTOR_ID]: actorType, [TARGET_ID]: targetType });

        const response = await update(TARGET_ID, { type });

        expect(response.status).toBe(403);
        expect(mockPrisma.profile.update).not.toHaveBeenCalled();
      }
    );

    it('saves other fields when staff echo the current role of the account', async () => {
      seedProfiles({ [ACTOR_ID]: 'HELPDESK', [TARGET_ID]: 'ADMIN' });

      const response = await update(TARGET_ID, { name: 'Pat', type: 'admin' });

      expect(response.status).toBe(200);
      expect(writtenData()).toEqual(expect.objectContaining({ name: 'Pat' }));
      expect(writtenData()).not.toHaveProperty('type');
    });

    it('returns 400 for an unrecognised type', async () => {
      seedProfiles({ [ACTOR_ID]: 'SUPER_ADMIN', [TARGET_ID]: 'CLIENT' });

      const response = await update(TARGET_ID, { type: 'owner' });

      expect(response.status).toBe(400);
      expect(mockPrisma.profile.update).not.toHaveBeenCalled();
    });
  });
});

describe('PUT /api/users/new role rules', () => {
  const create = (body: Record<string, unknown>) =>
    PUT(request('PUT', 'new', { email: 'new.person@example.com', ...body }));

  it.each([
    ['SUPER_ADMIN', 'super_admin', 'SUPER_ADMIN'],
    ['SUPER_ADMIN', 'admin', 'ADMIN'],
    ['ADMIN', 'helpdesk', 'HELPDESK'],
    ['ADMIN', 'client', 'CLIENT'],
    ['HELPDESK', 'driver', 'DRIVER'],
  ])('%s creates a %s account', async (actorType, type, expectedType) => {
    seedProfiles({ [ACTOR_ID]: actorType });

    const response = await create({ type });

    expect(response.status).toBe(200);
    expect(mockPrisma.profile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: expectedType }),
    });
  });

  it.each([
    ['ADMIN', 'admin'],
    ['ADMIN', 'super_admin'],
    ['HELPDESK', 'helpdesk'],
    ['HELPDESK', 'admin'],
    ['HELPDESK', 'super_admin'],
  ])('returns 403 and creates nothing when %s requests a %s account', async (actorType, type) => {
    seedProfiles({ [ACTOR_ID]: actorType });

    const response = await create({ type });

    expect(response.status).toBe(403);
    expect(mockPrisma.profile.create).not.toHaveBeenCalled();
  });

  it('returns 400 for an unrecognised type', async () => {
    seedProfiles({ [ACTOR_ID]: 'SUPER_ADMIN' });

    const response = await create({ type: 'owner' });

    expect(response.status).toBe(400);
    expect(mockPrisma.profile.create).not.toHaveBeenCalled();
  });
});

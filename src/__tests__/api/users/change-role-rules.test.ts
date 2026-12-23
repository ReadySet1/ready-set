import { POST } from '@/app/api/users/[userId]/change-role/route';
import { createClient } from '@/utils/supabase/server';
import { createPostRequest } from '@/__tests__/helpers/api-test-helpers';

jest.mock('@/utils/supabase/server');
jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    profile: { findUnique: jest.fn(), update: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const mockCreateAuditEntry = jest.fn().mockResolvedValue(undefined);
jest.mock('@/services/userAuditService', () => ({
  UserAuditService: jest.fn().mockImplementation(() => ({
    createAuditEntry: mockCreateAuditEntry,
  })),
}));

const mockPrisma = jest.requireMock('@/utils/prismaDB').prisma;

const ROLES = ['SUPER_ADMIN', 'ADMIN', 'HELPDESK', 'CLIENT', 'VENDOR', 'DRIVER'] as const;

// Written out on purpose: the route must match this table, not the module it uses.
const MAY_GRANT: Record<string, readonly string[]> = {
  SUPER_ADMIN: ROLES,
  ADMIN: ['HELPDESK', 'CLIENT', 'VENDOR', 'DRIVER'],
  HELPDESK: ['CLIENT', 'VENDOR', 'DRIVER'],
  CLIENT: [],
  VENDOR: [],
  DRIVER: [],
};

describe('POST /api/users/[userId]/change-role follows the shared role rules', () => {
  const mockTx = { profile: { update: jest.fn() } };

  const callAs = async (
    actorRole: string,
    currentRole: string,
    newRole: string,
    { actorId = 'actor-id', targetId = 'target-id', deletedAt = null as Date | null } = {}
  ) => {
    (createClient as jest.Mock).mockResolvedValue({
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: actorId } }, error: null }) },
    });
    mockPrisma.profile.findUnique.mockImplementation(
      async ({ where }: { where: { id: string } }) =>
        where.id === actorId && actorId !== targetId
          ? { type: actorRole }
          : { type: currentRole, deletedAt }
    );
    mockTx.profile.update.mockResolvedValue({ id: targetId, type: newRole });
    const request = createPostRequest(
      `http://localhost:3000/api/users/${targetId}/change-role`,
      { newRole }
    );
    return POST(request, { params: Promise.resolve({ userId: targetId }) });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(
      async (callback: (tx: typeof mockTx) => Promise<unknown>) => callback(mockTx)
    );
  });

  const cases = ROLES.flatMap((actor) =>
    ROLES.flatMap((current) =>
      ROLES.filter((requested) => requested !== current).map(
        (requested) => [actor, current, requested] as const
      )
    )
  );

  it.each(cases)('%s changing a %s account to %s', async (actor, current, requested) => {
    const allowed =
      MAY_GRANT[actor]!.includes(current) && MAY_GRANT[actor]!.includes(requested);

    const response = await callAs(actor, current, requested);

    if (allowed) {
      expect(response.status).toBe(200);
      expect(mockTx.profile.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'target-id' }, data: { type: requested } })
      );
      expect(mockCreateAuditEntry).toHaveBeenCalledTimes(1);
    } else {
      expect(response.status).toBe(403);
      expect(mockTx.profile.update).not.toHaveBeenCalled();
      expect(mockCreateAuditEntry).not.toHaveBeenCalled();
    }
  });

  it.each(['SUPER_ADMIN', 'ADMIN', 'HELPDESK'])(
    'refuses a %s changing their own role',
    async (role) => {
      const response = await callAs(role, role, 'CLIENT', { actorId: 'same-id', targetId: 'same-id' });

      expect(response.status).toBe(403);
      expect(mockTx.profile.update).not.toHaveBeenCalled();
    }
  );

  it('answers 200 without writing when the role is unchanged', async () => {
    const response = await callAs('ADMIN', 'CLIENT', 'client');

    expect(response.status).toBe(200);
    expect(mockTx.profile.update).not.toHaveBeenCalled();
    expect(mockCreateAuditEntry).not.toHaveBeenCalled();
  });

  it('refuses to change the role of a deleted account', async () => {
    const response = await callAs('SUPER_ADMIN', 'CLIENT', 'VENDOR', { deletedAt: new Date() });

    expect(response.status).toBe(409);
    expect(mockTx.profile.update).not.toHaveBeenCalled();
  });
});

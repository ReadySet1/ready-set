/**
 * PUT /api/users/updateUserStatus changes the status of an account only when
 * the signed-in staff member may grant that account's current role.
 */
import { PUT } from '../route';
import { prisma } from '@/utils/prismaDB';
import { createClient } from '@/utils/supabase/server';
import { createPutRequest } from '@/__tests__/helpers/api-test-helpers';

jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    profile: { findUnique: jest.fn(), update: jest.fn() },
    $transaction: jest.fn(),
  },
}));

jest.mock('@/utils/supabase/server', () => ({
  createClient: jest.fn(),
}));

jest.mock('@/services/userAuditService', () => ({
  UserAuditService: jest.fn().mockImplementation(() => ({
    createAuditEntry: jest.fn().mockResolvedValue(undefined),
  })),
}));

const mockPrisma = prisma as any;
const txUpdate = jest.fn();

function setup(actorType: string, targetType: string, actorId = 'actor-1') {
  (createClient as jest.Mock).mockResolvedValue({
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: actorId } } }) },
    from: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue({ data: { type: actorType }, error: null }),
  });
  mockPrisma.profile.findUnique.mockResolvedValue({ status: 'ACTIVE', type: targetType });
}

const changeStatus = (userId = 'target-1') =>
  PUT(
    createPutRequest('http://localhost:3000/api/users/updateUserStatus', {
      userId,
      newStatus: 'pending',
    })
  );

describe('PUT /api/users/updateUserStatus role rules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    txUpdate.mockResolvedValue({ id: 'target-1', status: 'PENDING' });
    mockPrisma.$transaction.mockImplementation(async (callback: any) =>
      callback({ profile: { update: txUpdate } })
    );
  });

  it.each([
    ['SUPER_ADMIN', 'SUPER_ADMIN'],
    ['SUPER_ADMIN', 'ADMIN'],
    ['ADMIN', 'HELPDESK'],
    ['ADMIN', 'CLIENT'],
    ['HELPDESK', 'DRIVER'],
    ['HELPDESK', 'VENDOR'],
  ])('%s changes the status of a %s account', async (actorType, targetType) => {
    setup(actorType, targetType);

    const response = await changeStatus();

    expect(response.status).toBe(200);
    expect(txUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'target-1' }, data: { status: 'PENDING' } })
    );
  });

  it.each([
    ['ADMIN', 'ADMIN'],
    ['ADMIN', 'SUPER_ADMIN'],
    ['HELPDESK', 'HELPDESK'],
    ['HELPDESK', 'ADMIN'],
    ['HELPDESK', 'SUPER_ADMIN'],
  ])('returns 403 and writes nothing when %s targets a %s account', async (actorType, targetType) => {
    setup(actorType, targetType);

    const response = await changeStatus();

    expect(response.status).toBe(403);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(txUpdate).not.toHaveBeenCalled();
  });
});

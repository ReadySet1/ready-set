/**
 * POST /api/file-uploads/cleanup removes uploads that were never linked to an
 * order. Non-staff callers act on their own uploads only; staff (ADMIN /
 * SUPER_ADMIN / HELPDESK) may name another user. The body is validated before
 * anything is read or removed.
 */
import { NextRequest } from 'next/server';

jest.mock('@/lib/auth-middleware', () => ({ withAuth: jest.fn() }));
jest.mock('@/utils/supabase/server', () => ({
  __esModule: true,
  createClient: jest.fn(),
}));
jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    fileUpload: { findMany: jest.fn(), deleteMany: jest.fn() },
    cateringRequest: { findFirst: jest.fn() },
    onDemand: { findFirst: jest.fn() },
  },
}));

import { withAuth } from '@/lib/auth-middleware';
import { createClient } from '@/utils/supabase/server';
import { prisma } from '@/utils/prismaDB';
import { POST } from '@/app/api/file-uploads/cleanup/route';

const mockedWithAuth = withAuth as jest.Mock;
const mockedPrisma = prisma as any;

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const FILE_ID = '77777777-7777-4777-8777-777777777777';
const TEMP_ENTITY_ID = 'temp-99999999-9999-4999-8999-999999999999';

const removeMock = jest.fn();

const signedIn = (type: string, id = USER_ID) =>
  mockedWithAuth.mockResolvedValue({ success: true, context: { user: { id, email: 'u@rs.com', type } } });

const post = (body: unknown) =>
  new NextRequest('http://localhost:3000/api/file-uploads/cleanup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const expectNothingTouched = () => {
  expect(mockedPrisma.fileUpload.findMany).not.toHaveBeenCalled();
  expect(mockedPrisma.fileUpload.deleteMany).not.toHaveBeenCalled();
  expect(removeMock).not.toHaveBeenCalled();
};

beforeEach(() => {
  jest.clearAllMocks();
  removeMock.mockResolvedValue({ data: [], error: null });
  (createClient as jest.Mock).mockResolvedValue({
    storage: { from: jest.fn(() => ({ remove: removeMock })) },
  });
  mockedPrisma.fileUpload.findMany.mockResolvedValue([
    { id: FILE_ID, fileUrl: `https://x.supabase.co/storage/v1/object/sign/fileUploader/catering_order/${TEMP_ENTITY_ID}/a.pdf`, category: 'catering-order' },
  ]);
  mockedPrisma.fileUpload.deleteMany.mockResolvedValue({ count: 1 });
  mockedPrisma.cateringRequest.findFirst.mockResolvedValue(null);
  mockedPrisma.onDemand.findFirst.mockResolvedValue(null);
  signedIn('CLIENT');
});

describe('POST /api/file-uploads/cleanup', () => {
  describe('body validation', () => {
    it.each([
      ['userId is an object', { fileKeys: [FILE_ID], userId: { not: null } }],
      ['userId is a number', { fileKeys: [FILE_ID], userId: 42 }],
      ['entityId is an object', { entityId: { contains: '' } }],
      ['entityType is an object', { entityId: TEMP_ENTITY_ID, entityType: { not: null } }],
      ['fileKeys is a string', { fileKeys: FILE_ID }],
      ['fileKeys holds a non-string', { fileKeys: [{ not: null }] }],
      ['neither fileKeys nor entityId is given', {}],
      ['the body is not an object', [FILE_ID]],
    ])('answers 400 when %s', async (_label, body) => {
      const response = await POST(post(body));
      expect(response.status).toBe(400);
      expectNothingTouched();
    });

    it('answers 400 when the body is not JSON', async () => {
      const response = await POST(post('not json{'));
      expect(response.status).toBe(400);
      expectNothingTouched();
    });
  });

  it('answers 401 when nobody is signed in', async () => {
    mockedWithAuth.mockResolvedValue({
      success: false,
      response: new Response(JSON.stringify({ error: 'Authentication required' }), { status: 401 }),
      context: {},
    });
    const response = await POST(post({ fileKeys: [FILE_ID] }));
    expect(response.status).toBe(401);
    expectNothingTouched();
  });

  describe('non-staff callers act on their own uploads only', () => {
    it.each(['CLIENT', 'VENDOR', 'DRIVER'])('%s naming another user gets 403', async (role) => {
      signedIn(role);
      const response = await POST(post({ fileKeys: [FILE_ID], userId: OTHER_ID }));
      expect(response.status).toBe(403);
      expectNothingTouched();
    });

    it('answers 403 for an entity cleanup that names another user', async () => {
      const response = await POST(post({ entityId: TEMP_ENTITY_ID, userId: OTHER_ID }));
      expect(response.status).toBe(403);
      expectNothingTouched();
    });

    it('scopes file-key cleanup to the caller when no userId is sent', async () => {
      const response = await POST(
        post({ fileKeys: [FILE_ID], entityId: TEMP_ENTITY_ID, entityType: 'catering_order' }),
      );
      expect(response.status).toBe(200);
      expect(mockedPrisma.fileUpload.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: USER_ID }) }),
      );
      expect(mockedPrisma.fileUpload.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: USER_ID }) }),
      );
    });

    it('accepts the caller naming their own id', async () => {
      const response = await POST(post({ fileKeys: [FILE_ID], userId: USER_ID }));
      expect(response.status).toBe(200);
      expect(mockedPrisma.fileUpload.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: USER_ID }) }),
      );
    });

    it('scopes entity cleanup to the caller', async () => {
      const response = await POST(post({ entityId: TEMP_ENTITY_ID, entityType: 'on_demand' }));
      expect(response.status).toBe(200);
      expect(mockedPrisma.fileUpload.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: USER_ID }) }),
      );
      expect(mockedPrisma.fileUpload.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: USER_ID }) }),
      );
    });
  });

  describe('staff may act on another user', () => {
    it.each(['ADMIN', 'SUPER_ADMIN', 'HELPDESK', 'admin'])('%s may pass another user id', async (role) => {
      signedIn(role);
      const response = await POST(post({ fileKeys: [FILE_ID], userId: OTHER_ID }));
      expect(response.status).toBe(200);
      expect(mockedPrisma.fileUpload.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: OTHER_ID }) }),
      );
      expect(mockedPrisma.fileUpload.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: OTHER_ID }) }),
      );
    });

    it('defaults to the staff caller when no userId is sent', async () => {
      signedIn('ADMIN');
      const response = await POST(post({ fileKeys: [FILE_ID] }));
      expect(response.status).toBe(200);
      expect(mockedPrisma.fileUpload.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: USER_ID }) }),
      );
    });
  });
});

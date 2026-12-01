/**
 * DELETE /api/file-uploads removes a file from storage and its record. Only
 * the file's owner, staff (ADMIN / SUPER_ADMIN / HELPDESK), or the applicant
 * session that uploaded it (via x-upload-token) may delete it. Every rejected
 * request must leave storage and the database untouched.
 */
import { NextRequest, NextResponse } from 'next/server';

jest.mock('@/lib/auth-middleware', () => ({ withAuth: jest.fn() }));
jest.mock('@/utils/supabase/server', () => ({
  __esModule: true,
  createClient: jest.fn(),
  createAdminClient: jest.fn(),
}));
jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    fileUpload: { findUnique: jest.fn(), findMany: jest.fn(), delete: jest.fn() },
    cateringRequest: { findFirst: jest.fn() },
    onDemand: { findFirst: jest.fn() },
  },
}));
jest.mock('@/lib/upload-security');
jest.mock('@/utils/file-service', () => ({
  STORAGE_BUCKETS: { DEFAULT: 'fileUploader' },
  initializeStorageBuckets: jest.fn(),
  diagnoseStorageIssues: jest.fn(),
}));

import { withAuth } from '@/lib/auth-middleware';
import { createAdminClient } from '@/utils/supabase/server';
import { prisma } from '@/utils/prismaDB';
import { DELETE } from '@/app/api/file-uploads/route';

const mockedWithAuth = withAuth as jest.Mock;
const mockedCreateAdminClient = createAdminClient as jest.Mock;
const mockedPrisma = prisma as any;

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const ORDER_ID = '33333333-3333-4333-8333-333333333333';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_SESSION_ID = '55555555-5555-4555-8555-555555555555';
const APPLICATION_ID = '66666666-6666-4666-8666-666666666666';
const FILE_ID = '77777777-7777-4777-8777-777777777777';
const DRIVER_ID = '88888888-8888-4888-8888-888888888888';
const TEMP_ENTITY_ID = 'temp-99999999-9999-4999-8999-999999999999';
const TOKEN = 'session-token-a';
const OTHER_TOKEN = 'session-token-b';

type FileRow = Record<string, any>;
type SessionRow = { id: string; session_token: string; session_expires_at: string; completed: boolean };

let files: Record<string, FileRow>;
let sessions: SessionRow[];
const removeMock = jest.fn();

const makeFile = (overrides: FileRow = {}): FileRow => {
  const filePath = overrides.filePath ?? `users/${USER_ID}/doc.pdf`;
  return {
    id: FILE_ID,
    fileName: 'doc.pdf',
    fileUrl: `https://example.supabase.co/storage/v1/object/public/fileUploader/${filePath}`,
    filePath,
    userId: null,
    cateringRequestId: null,
    onDemandId: null,
    jobApplicationId: null,
    isTemporary: false,
    ...overrides,
  };
};

const applicantFile = (overrides: FileRow = {}) =>
  makeFile({ filePath: `job-applications/temp/${SESSION_ID}/license.pdf`, isTemporary: true, ...overrides });

const makeSession = (overrides: Partial<SessionRow> = {}): SessionRow => ({
  id: SESSION_ID,
  session_token: TOKEN,
  session_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  completed: false,
  ...overrides,
});

const signedIn = (type: string, id = USER_ID) =>
  mockedWithAuth.mockResolvedValue({ success: true, context: { user: { id, email: 'u@rs.com', type } } });

const anonymous = () => mockedWithAuth.mockResolvedValue({ success: true, context: {} });

const del = (query: string, headers: Record<string, string> = {}, body?: string) =>
  new NextRequest(`http://localhost:3000/api/file-uploads${query}`, {
    method: 'DELETE',
    headers,
    body,
  });

const expectNothingDeleted = () => {
  expect(removeMock).not.toHaveBeenCalled();
  expect(mockedPrisma.fileUpload.delete).not.toHaveBeenCalled();
};

const expectDeleted = () => {
  expect(removeMock).toHaveBeenCalledTimes(1);
  expect(mockedPrisma.fileUpload.delete).toHaveBeenCalledWith({ where: { id: FILE_ID } });
};

beforeEach(() => {
  jest.clearAllMocks();
  files = {};
  sessions = [makeSession(), makeSession({ id: OTHER_SESSION_ID, session_token: OTHER_TOKEN })];

  removeMock.mockResolvedValue({ data: [], error: null });
  mockedCreateAdminClient.mockResolvedValue({
    storage: { from: jest.fn(() => ({ remove: removeMock })) },
    from: jest.fn(() => {
      let token: string | undefined;
      const query = {
        select: () => query,
        eq: (_column: string, value: string) => {
          token = value;
          return query;
        },
        single: async () => {
          const session = sessions.find((s) => s.session_token === token);
          return session ? { data: session, error: null } : { data: null, error: { message: 'not found' } };
        },
      };
      return query;
    }),
  });

  mockedPrisma.fileUpload.findUnique.mockImplementation(async ({ where }: any) => files[where.id] ?? null);
  mockedPrisma.fileUpload.findMany.mockImplementation(async ({ where }: any) =>
    Object.values(files).filter(
      (f) =>
        where.id.in.includes(f.id) &&
        f.jobApplicationId === where.jobApplicationId &&
        typeof f.filePath === 'string' &&
        f.filePath.startsWith(where.filePath.startsWith),
    ),
  );
  mockedPrisma.fileUpload.delete.mockResolvedValue({ id: FILE_ID });
  mockedPrisma.cateringRequest.findFirst.mockResolvedValue(null);
  mockedPrisma.onDemand.findFirst.mockResolvedValue(null);
});

describe('DELETE /api/file-uploads', () => {
  describe('request validation', () => {
    it('returns 401 without credentials and does not look up the file', async () => {
      anonymous();
      files[FILE_ID] = makeFile({ userId: USER_ID });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(401);
      expect(mockedPrisma.fileUpload.findUnique).not.toHaveBeenCalled();
      expectNothingDeleted();
    });

    it('returns 400 when no fileId is given', async () => {
      signedIn('ADMIN');
      const res = await DELETE(del(''));
      expect(res.status).toBe(400);
      expectNothingDeleted();
    });

    it('returns 400 when only fileUrl is given', async () => {
      signedIn('ADMIN');
      files[FILE_ID] = makeFile();
      const res = await DELETE(del(`?fileUrl=${encodeURIComponent(files[FILE_ID]!.fileUrl)}`));
      expect(res.status).toBe(400);
      expectNothingDeleted();
    });

    it('accepts fileId in a JSON body', async () => {
      signedIn('DRIVER');
      files[FILE_ID] = makeFile({ userId: USER_ID });
      const res = await DELETE(
        del('', { 'content-type': 'application/json' }, JSON.stringify({ fileId: FILE_ID })),
      );
      expect(res.status).toBe(200);
      expectDeleted();
    });

    it('passes through an authentication error from withAuth', async () => {
      mockedWithAuth.mockResolvedValue({
        success: false,
        response: NextResponse.json({ error: 'Authentication error' }, { status: 500 }),
        context: {},
      });
      files[FILE_ID] = makeFile({ userId: USER_ID });
      const res = await DELETE(del(`?fileId=${FILE_ID}`));
      expect(res.status).toBe(500);
      expectNothingDeleted();
    });
  });

  describe('signed-in users', () => {
    it('lets the owner delete their file', async () => {
      signedIn('DRIVER');
      files[FILE_ID] = makeFile({ userId: USER_ID });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(200);
      expect((await res.json()).success).toBe(true);
      expectDeleted();
    });

    it("returns 404 for another user's file", async () => {
      signedIn('DRIVER');
      files[FILE_ID] = makeFile({ userId: OTHER_ID });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'File not found' });
      expectNothingDeleted();
    });

    it.each(['ADMIN', 'SUPER_ADMIN', 'HELPDESK'])('lets %s delete any file', async (role) => {
      signedIn(role);
      files[FILE_ID] = makeFile({ userId: OTHER_ID });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(200);
      expectDeleted();
    });

    it('returns 404 to staff when the file does not exist', async () => {
      signedIn('ADMIN');
      const res = await DELETE(del(`?fileId=${FILE_ID}`));
      expect(res.status).toBe(404);
      expectNothingDeleted();
    });

    it('lets the order owner delete a catering order file', async () => {
      signedIn('CLIENT');
      files[FILE_ID] = makeFile({ cateringRequestId: ORDER_ID, filePath: `orders/catering/${ORDER_ID}/a.pdf` });
      mockedPrisma.cateringRequest.findFirst.mockResolvedValue({ id: ORDER_ID });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(200);
      expect(mockedPrisma.cateringRequest.findFirst).toHaveBeenCalledWith({
        where: { id: ORDER_ID, userId: USER_ID, deletedAt: null },
        select: { id: true },
      });
      expectDeleted();
    });

    it("returns 404 for a file on someone else's catering order", async () => {
      signedIn('CLIENT');
      files[FILE_ID] = makeFile({ cateringRequestId: ORDER_ID, filePath: `orders/catering/${ORDER_ID}/a.pdf` });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(404);
      expectNothingDeleted();
    });

    it('lets the order owner delete an on-demand order file', async () => {
      signedIn('CLIENT');
      files[FILE_ID] = makeFile({ onDemandId: ORDER_ID, filePath: `orders/on-demand/${ORDER_ID}/a.pdf` });
      mockedPrisma.onDemand.findFirst.mockResolvedValue({ id: ORDER_ID });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(200);
      expectDeleted();
    });

    // Folders the order forms upload temporary attachments to:
    // CreateCateringOrderForm, CateringRequestForm and CreateOnDemandOrderForm.
    it.each(['catering_order', 'catering_request', 'orders/on-demand'])(
      'lets a signed-in user delete a temporary attachment in %s that is not linked yet',
      async (folder) => {
        signedIn('CLIENT');
        files[FILE_ID] = makeFile({ isTemporary: true, filePath: `${folder}/${TEMP_ENTITY_ID}/a.pdf` });

        const res = await DELETE(del(`?fileId=${FILE_ID}`));

        expect(res.status).toBe(200);
        expectDeleted();
      },
    );

    it.each([
      ['not temporary', { isTemporary: false }],
      ['linked to an application', { jobApplicationId: APPLICATION_ID }],
      ['outside the order folders', { filePath: `general/${TEMP_ENTITY_ID}/a.pdf` }],
      ['inside a subfolder', { filePath: `catering_request/${TEMP_ENTITY_ID}/x/a.pdf` }],
      ['under a temporary id of another format', { filePath: 'catering_request/temp-123-abc/a.pdf' }],
      ['under a real order id', { filePath: `orders/catering/${ORDER_ID}/a.pdf` }],
    ])('returns 404 for an unlinked file that is %s', async (_label, overrides) => {
      signedIn('CLIENT');
      files[FILE_ID] = makeFile({
        isTemporary: true,
        filePath: `catering_request/${TEMP_ENTITY_ID}/a.pdf`,
        ...overrides,
      });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(404);
      expectNothingDeleted();
    });

    it('returns 404 for an applicant file when no upload token is sent', async () => {
      signedIn('CLIENT');
      files[FILE_ID] = applicantFile();

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(404);
      expectNothingDeleted();
    });

    it('lets a signed-in applicant delete with the upload token of their session', async () => {
      signedIn('CLIENT');
      files[FILE_ID] = applicantFile();

      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': TOKEN }));

      expect(res.status).toBe(200);
      expectDeleted();
    });

    it.each([
      ['an unknown', 'unknown-token', () => {}],
      ['a completed', TOKEN, () => { sessions = [makeSession({ completed: true })]; }],
    ])('returns 404 to a non-owner sending %s upload token', async (_label, token, setup) => {
      signedIn('CLIENT');
      setup();
      files[FILE_ID] = makeFile({ userId: OTHER_ID });

      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': token }));

      expect(res.status).toBe(404);
      expectNothingDeleted();
    });
  });

  // Pickup photos, proofs of delivery and signatures: staff-only, whoever
  // owns the order or uploaded the file.
  describe('delivery evidence', () => {
    const evidence = (overrides: FileRow = {}) =>
      makeFile({
        userId: DRIVER_ID,
        cateringRequestId: ORDER_ID,
        category: 'proof_of_delivery',
        filePath: `deliveries/${ORDER_ID}/pod-${ORDER_ID}-1700000000000.jpg`,
        ...overrides,
      });

    const ownsTheOrder = () => mockedPrisma.cateringRequest.findFirst.mockResolvedValue({ id: ORDER_ID });

    it('returns 404 to the order owner for a proof of delivery', async () => {
      signedIn('CLIENT');
      ownsTheOrder();
      files[FILE_ID] = evidence();

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'File not found' });
      expectNothingDeleted();
    });

    it('returns 404 to the order owner for a signature with no uploader', async () => {
      signedIn('CLIENT');
      ownsTheOrder();
      files[FILE_ID] = evidence({
        userId: null,
        category: 'pickup_signature',
        filePath: `deliveries/${ORDER_ID}/pickup-signature-1700000000000.png`,
      });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(404);
      expectNothingDeleted();
    });

    it('returns 404 to the order owner for an order file with no path', async () => {
      signedIn('CLIENT');
      ownsTheOrder();
      files[FILE_ID] = evidence({ userId: USER_ID, category: 'catering', filePath: null });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(404);
      expectNothingDeleted();
    });

    it('returns 404 to the driver who uploaded it', async () => {
      signedIn('DRIVER', DRIVER_ID);
      files[FILE_ID] = evidence();

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(404);
      expectNothingDeleted();
    });

    it.each(['ADMIN', 'SUPER_ADMIN', 'HELPDESK'])('lets %s delete it', async (role) => {
      signedIn(role, OTHER_ID);
      files[FILE_ID] = evidence();

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(200);
      expectDeleted();
    });

    it('still lets the order owner delete an attachment they uploaded to the order', async () => {
      signedIn('CLIENT');
      ownsTheOrder();
      files[FILE_ID] = evidence({
        userId: null,
        category: 'catering-order',
        filePath: `catering_request/${TEMP_ENTITY_ID}/a.pdf`,
      });

      const res = await DELETE(del(`?fileId=${FILE_ID}`));

      expect(res.status).toBe(200);
      expectDeleted();
    });
  });

  describe('applicants with an upload token', () => {
    beforeEach(() => anonymous());

    it('lets the session delete its own unlinked file', async () => {
      files[FILE_ID] = applicantFile();

      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': TOKEN }));

      expect(res.status).toBe(200);
      expectDeleted();
    });

    it('returns 404 for a file uploaded by another session', async () => {
      files[FILE_ID] = applicantFile();

      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': OTHER_TOKEN }));

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'File not found' });
      expectNothingDeleted();
    });

    it('returns 404 once the file is linked to an application', async () => {
      files[FILE_ID] = applicantFile({ jobApplicationId: APPLICATION_ID, isTemporary: false });

      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': TOKEN }));

      expect(res.status).toBe(404);
      expectNothingDeleted();
    });

    it('returns 404 for a file that is not an applicant upload', async () => {
      files[FILE_ID] = makeFile({ userId: USER_ID });

      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': TOKEN }));

      expect(res.status).toBe(404);
      expect(mockedPrisma.fileUpload.findUnique).not.toHaveBeenCalled();
      expectNothingDeleted();
    });

    it('returns 401 for an unknown token', async () => {
      files[FILE_ID] = applicantFile();
      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': 'unknown' }));
      expect(res.status).toBe(401);
      expectNothingDeleted();
    });

    it('returns 401 for an expired session', async () => {
      sessions = [makeSession({ session_expires_at: new Date(Date.now() - 1000).toISOString() })];
      files[FILE_ID] = applicantFile();
      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': TOKEN }));
      expect(res.status).toBe(401);
      expectNothingDeleted();
    });

    it('returns 410 for a completed session', async () => {
      sessions = [makeSession({ completed: true })];
      files[FILE_ID] = applicantFile();
      const res = await DELETE(del(`?fileId=${FILE_ID}`, { 'x-upload-token': TOKEN }));
      expect(res.status).toBe(410);
      expectNothingDeleted();
    });
  });
});

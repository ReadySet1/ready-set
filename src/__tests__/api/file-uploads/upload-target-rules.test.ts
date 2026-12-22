/**
 * POST /api/file-uploads decides where a file is written and what it is
 * linked to:
 *  - a request authenticated only by an application-session token writes
 *    job-application files, to the session's own folder in the default bucket;
 *  - a signed-in non-staff user attaches files only to their own profile or
 *    to an order that is theirs (placed by them, or dispatched to them);
 *  - staff (ADMIN / SUPER_ADMIN / HELPDESK) may attach files to any entity;
 *  - the bucket always comes from the server-side allowlist.
 * Every rejected request must leave storage and the database untouched.
 */
jest.mock('@/utils/supabase/server', () => ({
  __esModule: true,
  createClient: jest.fn(),
  createAdminClient: jest.fn(),
}));
jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    fileUpload: { create: jest.fn() },
    cateringRequest: { findFirst: jest.fn() },
    onDemand: { findFirst: jest.fn() },
    profile: { findFirst: jest.fn() },
    jobApplication: { findFirst: jest.fn() },
  },
}));
jest.mock('@/lib/auth', () => ({ getUserRole: jest.fn() }));
jest.mock('@/lib/auth/driver-ownership', () => ({
  userIsDispatchedDriverForOrder: jest.fn(),
}));
jest.mock('@/lib/upload-security');
jest.mock('@/lib/upload-error-recorder', () => ({ reportUploadError: jest.fn() }));
jest.mock('@/lib/upload-error-handler', () => ({
  UploadErrorHandler: {
    categorizeError: jest.fn(() => ({
      type: 'UNKNOWN_ERROR',
      userMessage: 'An error occurred',
      correlationId: 'test-correlation-id',
      retryable: false,
    })),
    logError: jest.fn(),
    createValidationError: jest.fn(),
  },
  RetryHandler: {
    withRetry: jest.fn(async (operation: () => Promise<unknown>) => operation()),
  },
  FileValidator: {
    validateFile: jest.fn(() => null),
    sanitizeFilename: jest.fn((filename: string) => filename),
  },
  DEFAULT_RETRY_CONFIG: { maxAttempts: 3, baseDelay: 1000, maxDelay: 10000 },
  DEFAULT_VALIDATION_CONFIG: {},
}));
jest.mock('@/utils/file-service', () => ({
  STORAGE_BUCKETS: {
    DEFAULT: 'fileUploader',
    FILE_UPLOADER: 'fileUploader',
    CATERING_FILES: 'catering-files',
    USER_FILES: 'user-files',
    PROFILE_IMAGES: 'profile-images',
    ORDER_FILES: 'order-files',
  },
  initializeStorageBuckets: jest.fn(),
  diagnoseStorageIssues: jest.fn(),
}));

import { POST } from '@/app/api/file-uploads/route';
import { createClient, createAdminClient } from '@/utils/supabase/server';
import { prisma } from '@/utils/prismaDB';
import { getUserRole } from '@/lib/auth';
import { userIsDispatchedDriverForOrder } from '@/lib/auth/driver-ownership';
import { UploadSecurityManager } from '@/lib/upload-security';
import { createPostRequestWithFormData } from '@/__tests__/helpers/api-test-helpers';

const mockedPrisma = prisma as any;
const mockedGetUserRole = getUserRole as jest.Mock;
const mockedIsDispatchedDriver = userIsDispatchedDriverForOrder as jest.Mock;

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const ORDER_ID = '33333333-3333-4333-8333-333333333333';
const ON_DEMAND_ID = '44444444-4444-4444-8444-444444444444';
const APPLICATION_ID = '66666666-6666-4666-8666-666666666666';
const SESSION_ID = 'session-123';
const TOKEN = 'valid-session-token';
const TEMP_ORDER_ID = 'temp-99999999-9999-4999-8999-999999999999';
const DEFAULT_BUCKET = 'fileUploader';

/** Orders that exist, keyed by id, with the user who placed each. */
let cateringOrders: Record<string, { userId: string }>;
let onDemandOrders: Record<string, { userId: string }>;

const uploadMock = jest.fn();
const signedUrlMock = jest.fn();
const bucketMock = jest.fn();
const getUserMock = jest.fn();
const rpcMock = jest.fn();

const signedIn = (role: string | null, id = USER_ID) => {
  getUserMock.mockResolvedValue({ data: { user: { id } }, error: null });
  mockedGetUserRole.mockResolvedValue(role);
};

const upload = (fields: Record<string, string>, headers: Record<string, string> = {}) => {
  const formData = new FormData();
  formData.append('file', new File(['content'], 'document.pdf', { type: 'application/pdf' }));
  for (const [key, value] of Object.entries(fields)) formData.append(key, value);
  return POST(createPostRequestWithFormData('http://localhost:3000/api/file-uploads', formData, headers));
};

const uploadedPath = (): string => uploadMock.mock.calls[0][0];
const uploadBucket = (): string => bucketMock.mock.calls[bucketMock.mock.calls.length - 1][0];
const savedRecord = (): Record<string, any> => mockedPrisma.fileUpload.create.mock.calls[0][0].data;

const expectNothingWritten = () => {
  expect(uploadMock).not.toHaveBeenCalled();
  expect(mockedPrisma.fileUpload.create).not.toHaveBeenCalled();
};

const findOrder = (orders: () => Record<string, { userId: string }>) => async ({ where }: any) => {
  const order = orders()[where.id];
  if (!order) return null;
  if (where.userId !== undefined && where.userId !== order.userId) return null;
  return { id: where.id };
};

beforeEach(() => {
  jest.clearAllMocks();
  cateringOrders = {};
  onDemandOrders = {};

  getUserMock.mockResolvedValue({ data: { user: null }, error: null });
  rpcMock.mockResolvedValue({ error: null });
  (createClient as jest.Mock).mockResolvedValue({ auth: { getUser: getUserMock }, rpc: rpcMock });

  uploadMock.mockResolvedValue({ data: { path: 'stored' }, error: null });
  signedUrlMock.mockResolvedValue({ data: { signedUrl: 'https://signed.url/file.pdf' }, error: null });
  bucketMock.mockImplementation(() => ({
    upload: uploadMock,
    createSignedUrl: signedUrlMock,
    list: jest.fn().mockResolvedValue({ data: [], error: null }),
    remove: jest.fn().mockResolvedValue({ data: null, error: null }),
  }));
  const sessionQuery: any = {
    select: () => sessionQuery,
    eq: () => sessionQuery,
    single: async () => ({
      data: {
        id: SESSION_ID,
        session_token: TOKEN,
        session_expires_at: new Date(Date.now() + 3600000).toISOString(),
        upload_count: 0,
        max_uploads: 10,
        completed: false,
      },
      error: null,
    }),
  };
  (createAdminClient as jest.Mock).mockResolvedValue({
    from: jest.fn(() => sessionQuery),
    storage: { from: bucketMock },
  });

  (UploadSecurityManager.checkRateLimit as jest.Mock).mockResolvedValue(true);
  (UploadSecurityManager.validateFileSecurity as jest.Mock).mockResolvedValue({ isSecure: true, scanResults: {} });

  mockedGetUserRole.mockResolvedValue(null);
  mockedIsDispatchedDriver.mockResolvedValue(false);
  mockedPrisma.fileUpload.create.mockImplementation(async ({ data }: any) => ({ id: 'upload-1', ...data }));
  mockedPrisma.cateringRequest.findFirst.mockImplementation(findOrder(() => cateringOrders));
  mockedPrisma.onDemand.findFirst.mockImplementation(findOrder(() => onDemandOrders));
  mockedPrisma.profile.findFirst.mockImplementation(async ({ where }: any) => ({ id: where.id }));
  mockedPrisma.jobApplication.findFirst.mockResolvedValue({ id: APPLICATION_ID });
});

describe('POST /api/file-uploads — upload target rules', () => {
  describe('application-session uploads write only to the session folder', () => {
    const expectSessionUpload = () => {
      expect(uploadedPath()).toMatch(new RegExp(`^job-applications/temp/${SESSION_ID}/[^/]+\\.pdf$`));
      expect(uploadBucket()).toBe(DEFAULT_BUCKET);
      expect(savedRecord()).toEqual(
        expect.objectContaining({
          userId: null,
          cateringRequestId: null,
          onDemandId: null,
          jobApplicationId: null,
          isTemporary: true,
        }),
      );
    };

    it('stores the applicant flow under the session folder', async () => {
      const response = await upload(
        { entityType: 'job_application', entityId: 'temp_1766400000000_ab12cd', category: 'job-applications/temp/resume' },
        { 'x-upload-token': TOKEN },
      );
      expect(response.status).toBe(200);
      expectSessionUpload();
      expect(savedRecord().category).toBe('job-applications/temp/resume');
      expect(getUserMock).not.toHaveBeenCalled();
    });

    it.each([
      ['a user id', { entityType: 'user', entityId: OTHER_ID, category: 'job-applications/temp/resume' }],
      ['an order id', { entityType: 'catering', entityId: ORDER_ID, category: 'job-applications/temp/resume' }],
      ['an on-demand id', { entityType: 'on_demand', entityId: ON_DEMAND_ID, category: 'job-applications/x' }],
      ['an order category', { entityType: 'job_application', entityId: ORDER_ID, category: 'catering-order' }],
      ['an existing application id', { entityType: 'job_application', entityId: APPLICATION_ID, category: 'job-applications/temp/resume' }],
      ['another entity type', { entityType: 'documents', entityId: OTHER_ID, category: 'job-applications/temp/resume' }],
      ['no entity type', { entityId: OTHER_ID }],
    ])('keeps the session folder when the form names %s', async (_label, fields) => {
      cateringOrders[ORDER_ID] = { userId: OTHER_ID };
      onDemandOrders[ON_DEMAND_ID] = { userId: OTHER_ID };

      const response = await upload(fields, { 'x-upload-token': TOKEN });

      expect(response.status).toBe(200);
      expectSessionUpload();
      expect((await response.json()).file.entityType).toBe('job_application');
    });

    it('labels the record as a job-application file whatever category is sent', async () => {
      await upload(
        { entityType: 'job_application', entityId: ORDER_ID, category: 'catering-order' },
        { 'x-upload-token': TOKEN },
      );
      expect(savedRecord().category).toBe('job-applications');
    });

    it.each(['profile-images', 'user-assets', 'any-other-bucket'])(
      'uses the default bucket when the form asks for %s',
      async (bucketName) => {
        const response = await upload(
          { entityType: 'job_application', entityId: 'temp_1_a', category: 'job-applications/temp/license', bucketName },
          { 'x-upload-token': TOKEN },
        );
        expect(response.status).toBe(200);
        expect(bucketMock.mock.calls.every(([bucket]) => bucket === DEFAULT_BUCKET)).toBe(true);
      },
    );

    it('answers 401 without a session token', async () => {
      const response = await upload({ entityType: 'job_application', entityId: 'temp_1_a' });
      expect(response.status).toBe(401);
      expectNothingWritten();
    });
  });

  describe('signed-in non-staff users attach files only to what is theirs', () => {
    it.each(['CLIENT', 'VENDOR', 'DRIVER'])('%s may attach a file to their own profile', async (role) => {
      signedIn(role);
      const response = await upload({ entityType: 'user', entityId: USER_ID, category: 'license_photo', bucketName: DEFAULT_BUCKET });
      expect(response.status).toBe(200);
      expect(uploadedPath()).toMatch(new RegExp(`^users/${USER_ID}/`));
      expect(savedRecord().userId).toBe(USER_ID);
    });

    it.each(['CLIENT', 'VENDOR', 'DRIVER', null])('%s may not attach a file to another profile', async (role) => {
      signedIn(role);
      const response = await upload({ entityType: 'user', entityId: OTHER_ID, category: 'license_photo' });
      expect(response.status).toBe(403);
      expectNothingWritten();
    });

    it('may attach a file to a catering order they placed', async () => {
      signedIn('CLIENT');
      cateringOrders[ORDER_ID] = { userId: USER_ID };
      const response = await upload({ entityType: 'catering', entityId: ORDER_ID, category: 'catering-order', bucketName: DEFAULT_BUCKET });
      expect(response.status).toBe(200);
      expect(uploadedPath()).toMatch(new RegExp(`^orders/catering/${ORDER_ID}/`));
      expect(savedRecord().cateringRequestId).toBe(ORDER_ID);
    });

    it('may not attach a file to a catering order placed by someone else', async () => {
      signedIn('CLIENT');
      cateringOrders[ORDER_ID] = { userId: OTHER_ID };
      const response = await upload({ entityType: 'catering', entityId: ORDER_ID, category: 'catering-order' });
      expect(response.status).toBe(403);
      expectNothingWritten();
    });

    it('may attach a file to an on-demand order they placed', async () => {
      signedIn('CLIENT');
      onDemandOrders[ON_DEMAND_ID] = { userId: USER_ID };
      const response = await upload({ entityType: 'on_demand', entityId: ON_DEMAND_ID, category: 'on-demand' });
      expect(response.status).toBe(200);
      expect(savedRecord().onDemandId).toBe(ON_DEMAND_ID);
    });

    it('may not attach a file to an on-demand order placed by someone else', async () => {
      signedIn('CLIENT');
      onDemandOrders[ON_DEMAND_ID] = { userId: OTHER_ID };
      const response = await upload({ entityType: 'on_demand', entityId: ON_DEMAND_ID, category: 'on-demand' });
      expect(response.status).toBe(403);
      expectNothingWritten();
    });

    it('a driver may attach a file to an order dispatched to them', async () => {
      signedIn('DRIVER');
      cateringOrders[ORDER_ID] = { userId: OTHER_ID };
      mockedIsDispatchedDriver.mockImplementation(
        async (userId: string, orderId: string) => userId === USER_ID && orderId === ORDER_ID,
      );
      const response = await upload({ entityType: 'catering', entityId: ORDER_ID, category: 'catering-order' });
      expect(response.status).toBe(200);
      expect(savedRecord().cateringRequestId).toBe(ORDER_ID);
    });

    it('a driver may not attach a file to an order dispatched to someone else', async () => {
      signedIn('DRIVER');
      cateringOrders[ORDER_ID] = { userId: OTHER_ID };
      const response = await upload({ entityType: 'catering', entityId: ORDER_ID, category: 'catering-order' });
      expect(response.status).toBe(403);
      expect(mockedIsDispatchedDriver).toHaveBeenCalledWith(USER_ID, ORDER_ID);
      expectNothingWritten();
    });

    it.each([
      ['catering_order', 'catering', new RegExp(`^catering_order/${TEMP_ORDER_ID}/`)],
      ['catering_request', 'catering', new RegExp(`^catering_request/${TEMP_ORDER_ID}/`)],
      ['on_demand', 'on-demand', new RegExp(`^orders/on-demand/${TEMP_ORDER_ID}/`)],
    ])('may upload %s attachments before the order exists', async (entityType, category, expectedPath) => {
      signedIn('CLIENT');
      const response = await upload({ entityType, entityId: TEMP_ORDER_ID, category, bucketName: DEFAULT_BUCKET });
      expect(response.status).toBe(200);
      expect(uploadedPath()).toMatch(expectedPath);
      expect(savedRecord()).toEqual(
        expect.objectContaining({ isTemporary: true, cateringRequestId: null, onDemandId: null, userId: null }),
      );
    });

    it('checks the order when the category links to one, whatever entity type is sent', async () => {
      signedIn('CLIENT');
      cateringOrders[ORDER_ID] = { userId: OTHER_ID };
      const response = await upload({ entityType: 'documents', entityId: ORDER_ID, category: 'catering' });
      expect(response.status).toBe(403);
      expectNothingWritten();
    });

    it('may not attach a file to an existing entity of another kind', async () => {
      signedIn('CLIENT');
      const response = await upload({ entityType: 'documents', entityId: OTHER_ID });
      expect(response.status).toBe(403);
      expectNothingWritten();
    });

    it('answers 401 when nobody is signed in', async () => {
      const response = await upload({ entityType: 'user', entityId: USER_ID });
      expect(response.status).toBe(401);
      expectNothingWritten();
    });
  });

  describe('entity type and id are plain identifiers', () => {
    it.each([
      ['an entity type with a path separator', { entityType: 'users/shared', entityId: TEMP_ORDER_ID }],
      ['an entity type with dots', { entityType: '..', entityId: TEMP_ORDER_ID }],
      ['an entity id with a path separator', { entityType: 'user', entityId: `${USER_ID}/nested` }],
      ['an entity id with dots', { entityType: 'user', entityId: 'temp-../other' }],
    ])('answers 400 for %s', async (_label, fields) => {
      signedIn('ADMIN');
      const response = await upload(fields);
      expect(response.status).toBe(400);
      expectNothingWritten();
    });
  });

  describe('staff may attach files to any entity', () => {
    it.each(['ADMIN', 'SUPER_ADMIN', 'HELPDESK', 'admin'])('%s may attach a file to another profile', async (role) => {
      signedIn(role);
      const response = await upload({ entityType: 'user', entityId: OTHER_ID, category: 'license_photo' });
      expect(response.status).toBe(200);
      expect(uploadedPath()).toMatch(new RegExp(`^users/${OTHER_ID}/`));
      expect(savedRecord().userId).toBe(OTHER_ID);
    });

    it('may attach a file to any order', async () => {
      signedIn('HELPDESK');
      cateringOrders[ORDER_ID] = { userId: OTHER_ID };
      const response = await upload({ entityType: 'catering', entityId: ORDER_ID, category: 'catering-order' });
      expect(response.status).toBe(200);
      expect(savedRecord().cateringRequestId).toBe(ORDER_ID);
      expect(mockedIsDispatchedDriver).not.toHaveBeenCalled();
    });
  });

  describe('the bucket comes from the server-side allowlist', () => {
    it('uses the default bucket when none is requested', async () => {
      signedIn('CLIENT');
      const response = await upload({ entityType: 'user', entityId: USER_ID });
      expect(response.status).toBe(200);
      expect(uploadBucket()).toBe(DEFAULT_BUCKET);
      expect((await response.json()).file.bucketName).toBe(DEFAULT_BUCKET);
    });

    it('accepts a bucket that is on the allowlist', async () => {
      signedIn('ADMIN');
      const response = await upload({ entityType: 'user', entityId: OTHER_ID, bucketName: 'user-files' });
      expect(response.status).toBe(200);
      expect(uploadBucket()).toBe('user-files');
    });

    it.each(['CLIENT', 'ADMIN'])('answers 400 for %s when the bucket is not on the allowlist', async (role) => {
      signedIn(role);
      const response = await upload({ entityType: 'user', entityId: USER_ID, bucketName: 'some-other-bucket' });
      expect(response.status).toBe(400);
      expect(bucketMock).not.toHaveBeenCalledWith('some-other-bucket');
      expectNothingWritten();
    });
  });
});

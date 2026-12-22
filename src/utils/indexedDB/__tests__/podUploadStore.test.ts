import { PODUploadStore, StoredPODUpload } from '../podUploadStore';

// In-memory stand-in for the idb database. It follows IndexedDB on keys: a
// boolean is not a valid key, so an index query with one rejects with a
// DataError, while getAll returns every row.
const mockRows: StoredPODUpload[] = [];

const isValidKey = (key: unknown): boolean =>
  typeof key === 'string' ||
  typeof key === 'number' ||
  key instanceof Date ||
  Array.isArray(key);

const mockDb = {
  getAll: jest.fn(async () => [...mockRows]),
  getAllFromIndex: jest.fn(async (_store: string, _index: string, key: unknown) => {
    if (!isValidKey(key)) {
      throw new DOMException('The parameter is not a valid key.', 'DataError');
    }
    return [];
  }),
  get: jest.fn(async (_store: string, id: string) => mockRows.find((row) => row.id === id)),
  put: jest.fn(async (_store: string, value: StoredPODUpload) => {
    const index = mockRows.findIndex((row) => row.id === value.id);
    if (index >= 0) mockRows[index] = value;
    return value.id;
  }),
  close: jest.fn(),
};

jest.mock('idb', () => ({
  openDB: jest.fn(async () => mockDb),
}));

const makeUpload = (id: string, synced: boolean): StoredPODUpload => ({
  id,
  deliveryId: 'delivery-1',
  orderNumber: 'ORD-1',
  fileData: new ArrayBuffer(4),
  fileName: `${id}.jpg`,
  fileType: 'image/jpeg',
  fileSize: 4,
  createdAt: new Date().toISOString(),
  synced,
  syncAttempts: 0,
  uploadEndpoint: '/api/orders/ORD-1/pod',
});

describe('PODUploadStore pending reads', () => {
  beforeEach(() => {
    mockRows.length = 0;
    mockRows.push(
      makeUpload('pending-a', false),
      makeUpload('synced-b', true),
      makeUpload('pending-c', false),
    );
  });

  it('returns only the uploads that are not synced yet', async () => {
    const store = new PODUploadStore();

    const uploads = await store.getUnsyncedUploads();

    expect(uploads.map((u) => u.id)).toEqual(['pending-a', 'pending-c']);
  });

  it('counts only the uploads that are not synced yet', async () => {
    const store = new PODUploadStore();

    await expect(store.getUnsyncedCount()).resolves.toBe(2);
  });
});

describe('PODUploadStore markAsSynced', () => {
  beforeEach(() => {
    mockRows.length = 0;
    mockRows.push(makeUpload('pending-a', false));
  });

  it('drops the photo bytes of a synced upload', async () => {
    const store = new PODUploadStore();

    await store.markAsSynced('pending-a');

    const saved = mockRows.find((row) => row.id === 'pending-a');
    expect(saved?.synced).toBe(true);
    expect(saved?.fileData.byteLength).toBe(0);
  });
});

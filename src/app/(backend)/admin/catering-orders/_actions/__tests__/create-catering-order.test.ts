/**
 * Tests for createCateringOrder server action — notification dispatch.
 */
import { createCateringOrder } from "../catering-orders";
import { notifyOrderCreated } from "@/services/orders/notifyOrderCreated";
import { runAfterResponse } from "@/lib/api/after-response";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

jest.mock("@/lib/db/prisma", () => {
  const mockPrisma: any = {
    address: { create: jest.fn() },
    cateringRequest: { create: jest.fn() },
    fileUpload: {
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  mockPrisma.$transaction = jest.fn((callback: (tx: any) => unknown) =>
    callback(mockPrisma),
  );
  return { prisma: mockPrisma };
});

const mockStorageList = jest.fn().mockResolvedValue({ data: [], error: null });

jest.mock("@/utils/supabase/server", () => ({
  createClient: jest.fn(async () => ({
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: null } }) },
    storage: { from: jest.fn(() => ({ list: mockStorageList })) },
  })),
}));

jest.mock("@/lib/auth/staff-caller", () => ({ getStaffCaller: jest.fn() }));

jest.mock("@/lib/file-uploads/link-temporary-uploads", () => ({
  ...jest.requireActual("@/lib/file-uploads/link-temporary-uploads"),
  linkTemporaryUploads: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));

jest.mock("@/services/orders/notifyOrderCreated");
jest.mock("@/lib/api/after-response", () => ({
  runAfterResponse: jest.fn((_label: string, work: () => Promise<unknown>) => {
    void work();
  }),
}));

jest.mock("next/cache", () => ({
  revalidatePath: jest.fn(),
}));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const validInput = {
  userId: "550e8400-e29b-41d4-a716-446655440000",
  pickupDateTime: new Date("2026-10-01T10:00:00Z"),
  arrivalDateTime: new Date("2026-10-01T11:00:00Z"),
  needHost: "NO" as const,
  hoursNeeded: null,
  numberOfHosts: null,
  headcount: 50,
  orderTotal: 500,
  tip: null,
  clientAttention: "Front desk",
  pickupAddress: {
    street1: "123 Vendor St",
    city: "Austin",
    state: "TX",
    zip: "78701",
  },
  deliveryAddress: {
    street1: "456 Client Ave",
    city: "Austin",
    state: "TX",
    zip: "78702",
  },
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("createCateringOrder — caller authorization", () => {
  const { prisma } = jest.requireMock("@/lib/db/prisma");
  const { getStaffCaller } = jest.requireMock("@/lib/auth/staff-caller");

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects callers that are not staff (or not signed in) without writing anything", async () => {
    getStaffCaller.mockResolvedValue(null);

    const result = await createCateringOrder(validInput);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/unauthorized/i);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(notifyOrderCreated).not.toHaveBeenCalled();
  });
});

describe("createCateringOrder — notification dispatch", () => {
  const { prisma } = jest.requireMock("@/lib/db/prisma");
  const { getStaffCaller } = jest.requireMock("@/lib/auth/staff-caller");
  const NEW_ORDER_ID = "order-new-1";

  beforeEach(() => {
    jest.clearAllMocks();
    getStaffCaller.mockResolvedValue({ userId: "admin-1", isPrivileged: true });
    prisma.address.create.mockResolvedValue({ id: "addr-new" });
    prisma.cateringRequest.create.mockResolvedValue({
      id: NEW_ORDER_ID,
      orderNumber: "CATER-test",
    });
  });

  it("dispatches admin notification with source 'admin_dashboard' after order creation", async () => {
    const result = await createCateringOrder(validInput);

    expect(result.success).toBe(true);
    expect(runAfterResponse).toHaveBeenCalledWith(
      "admin-order-notification",
      expect.any(Function),
    );
    expect(notifyOrderCreated).toHaveBeenCalledWith({
      orderId: NEW_ORDER_ID,
      orderType: "catering",
      source: "admin_dashboard",
    });
  });
});

describe("createCateringOrder — temporary upload linking", () => {
  const { prisma } = jest.requireMock("@/lib/db/prisma");
  const { getStaffCaller } = jest.requireMock("@/lib/auth/staff-caller");
  const { linkTemporaryUploads } = jest.requireMock(
    "@/lib/file-uploads/link-temporary-uploads",
  );
  const Sentry = jest.requireMock("@sentry/nextjs");
  const NEW_ORDER_ID = "order-new-2";
  const TEMP_ID = "temp-3f2b8c1e-9a4d-4e7f-8b2a-1c5d6e7f8a9b";

  let fetchSpy: jest.Mock;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    getStaffCaller.mockResolvedValue({ userId: "admin-1", isPrivileged: true });
    prisma.address.create.mockResolvedValue({ id: "addr-new" });
    prisma.cateringRequest.create.mockResolvedValue({
      id: NEW_ORDER_ID,
      orderNumber: "CATER-test",
    });
    linkTemporaryUploads.mockResolvedValue(1);
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("links uploads to the new order directly, without an HTTP round-trip", async () => {
    const result = await createCateringOrder({ ...validInput, tempEntityId: TEMP_ID });

    expect(result.success).toBe(true);
    expect(linkTemporaryUploads).toHaveBeenCalledWith({
      tempEntityId: TEMP_ID,
      newEntityId: NEW_ORDER_ID,
      target: "catering",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("skips linking and logs a warning when the temporary id has an unexpected format", async () => {
    const malformed = "not-a-temp-id";
    const result = await createCateringOrder({ ...validInput, tempEntityId: malformed });

    expect(result.success).toBe(true);
    expect(linkTemporaryUploads).not.toHaveBeenCalled();
    expect(mockStorageList).not.toHaveBeenCalled();
    expect(prisma.fileUpload.findMany).not.toHaveBeenCalled();
    expect(prisma.fileUpload.update).not.toHaveBeenCalled();
    expect(prisma.fileUpload.updateMany).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0].join(" ")).toMatch(/unexpected format/i);
    expect(warnSpy.mock.calls[0].join(" ")).not.toContain(malformed);
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "tempEntityId has an unexpected format",
      { level: "warning", tags: { operation: "link-temporary-uploads-catering" } },
    );
    expect(JSON.stringify(Sentry.captureMessage.mock.calls)).not.toContain(malformed);
  });

  it("still creates the order and reports to Sentry when linking fails", async () => {
    const failure = new Error("db unavailable");
    linkTemporaryUploads.mockRejectedValue(failure);

    const result = await createCateringOrder({ ...validInput, tempEntityId: TEMP_ID });

    expect(result.success).toBe(true);
    expect(result.orderId).toBe(NEW_ORDER_ID);
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, {
      tags: { operation: "link-temporary-uploads-catering" },
    });
  });

  it("does not attempt linking when no temporary id is provided", async () => {
    const result = await createCateringOrder(validInput);

    expect(result.success).toBe(true);
    expect(linkTemporaryUploads).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

/**
 * Tests for the shared driver-ownership helper.
 *
 * Regression guard for the profile_id/user_id split: `drivers.profile_id` is
 * the canonical auth-user link (unique FK to profiles.id) while `user_id` is a
 * legacy duplicate that is NULL on most rows. Ownership checks that look at
 * `user_id` alone deny nearly every real driver, so these tests pin the
 * generated SQL to matching on BOTH columns.
 */

import {
  authorizeDriverAction,
  callerMayActOnDriver,
  driverOwnershipCondition,
  existingDriverOwnershipCondition,
  getActionCaller,
  getDriverForUser,
  userIsDispatchedDriverForOrder,
  userOwnsDriver,
} from "../driver-ownership";
import { prisma } from "@/utils/prismaDB";
import { headers } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getUserRole } from "@/lib/auth";

jest.mock("@/utils/prismaDB", () => ({
  prisma: { $queryRawUnsafe: jest.fn(), dispatch: { findFirst: jest.fn() } },
}));
jest.mock("next/headers", () => ({ headers: jest.fn() }));
jest.mock("@/utils/supabase/server", () => ({ createClient: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getUserRole: jest.fn() }));

const mockQuery = (prisma as unknown as { $queryRawUnsafe: jest.Mock })
  .$queryRawUnsafe;

const DRIVER_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  jest.clearAllMocks();
});

describe("driverOwnershipCondition", () => {
  it("matches on profile_id OR user_id (never user_id alone)", () => {
    const sql = driverOwnershipCondition(2);
    expect(sql).toContain("profile_id = $2::uuid");
    expect(sql).toContain("user_id = $2::uuid");
    expect(sql).toMatch(/OR/);
  });

  it("prefixes both columns with the table alias", () => {
    const sql = driverOwnershipCondition(3, "dr");
    expect(sql).toContain("dr.profile_id = $3::uuid");
    expect(sql).toContain("dr.user_id = $3::uuid");
  });
});

describe("existingDriverOwnershipCondition", () => {
  it("adds the soft-delete filter on top of the ownership match", () => {
    const sql = existingDriverOwnershipCondition(2);
    expect(sql).toContain("profile_id = $2::uuid");
    expect(sql).toContain("user_id = $2::uuid");
    expect(sql).toMatch(/deleted_at IS NULL/);
  });

  it("prefixes the soft-delete column with the table alias", () => {
    const sql = existingDriverOwnershipCondition(3, "dr");
    expect(sql).toContain("dr.profile_id = $3::uuid");
    expect(sql).toContain("dr.deleted_at IS NULL");
  });
});

describe("userOwnsDriver", () => {
  it("returns false for a null driverId without touching the DB", async () => {
    expect(await userOwnsDriver(null, USER_ID)).toBe(false);
    expect(await userOwnsDriver(undefined, USER_ID)).toBe(false);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("queries by both linkage columns and returns true on a match", async () => {
    mockQuery.mockResolvedValue([{ id: DRIVER_ID }]);

    const owns = await userOwnsDriver(DRIVER_ID, USER_ID);

    expect(owns).toBe(true);
    const [sql, ...params] = mockQuery.mock.calls[0];
    expect(sql).toContain("profile_id = $2::uuid");
    expect(sql).toContain("user_id = $2::uuid");
    expect(sql).toContain("deleted_at IS NULL");
    expect(params).toEqual([DRIVER_ID, USER_ID]);
  });

  it("returns false when no row links the driver to the user", async () => {
    mockQuery.mockResolvedValue([]);
    expect(await userOwnsDriver(DRIVER_ID, USER_ID)).toBe(false);
  });

  it("adds the is_active filter only when requireActive is set", async () => {
    mockQuery.mockResolvedValue([{ id: DRIVER_ID }]);

    await userOwnsDriver(DRIVER_ID, USER_ID);
    expect(mockQuery.mock.calls[0][0]).not.toContain("is_active");

    await userOwnsDriver(DRIVER_ID, USER_ID, { requireActive: true });
    expect(mockQuery.mock.calls[1][0]).toContain("is_active = true");
  });
});

describe("getActionCaller (Bearer-or-cookie identity)", () => {
  const mockHeaders = headers as jest.Mock;
  const mockCreateClient = createClient as jest.Mock;
  const mockGetUserRole = getUserRole as jest.Mock;
  const mockGetUser = jest.fn();

  /** Minimal ReadonlyHeaders stand-in. Keys are matched lowercase. */
  const headerBag = (entries: Record<string, string>) => ({
    get: (name: string) => entries[name.toLowerCase()] ?? null,
  });

  beforeEach(() => {
    mockCreateClient.mockResolvedValue({ auth: { getUser: mockGetUser } });
    mockGetUserRole.mockResolvedValue("DRIVER");
    mockHeaders.mockResolvedValue(headerBag({}));
  });

  it("resolves identity from the Bearer token without touching cookie auth", async () => {
    // 2026-08 field failure: stale auth cookies, valid in-memory session — the
    // Bearer header must be enough on its own.
    mockHeaders.mockResolvedValue(headerBag({ authorization: "Bearer tok-123" }));
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });

    const caller = await getActionCaller();

    expect(caller).toEqual({ userId: USER_ID, isPrivileged: false });
    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(mockGetUser).toHaveBeenCalledWith("tok-123");
  });

  it("uses cookie auth when there is no Authorization header", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });

    const caller = await getActionCaller();

    expect(caller).toEqual({ userId: USER_ID, isPrivileged: false });
    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(mockGetUser).toHaveBeenCalledWith();
  });

  it("falls back to cookie auth when the Bearer token does not validate", async () => {
    mockHeaders.mockResolvedValue(headerBag({ authorization: "Bearer stale-tok" }));
    mockGetUser
      .mockResolvedValueOnce({ data: { user: null }, error: { message: "invalid JWT" } })
      .mockResolvedValueOnce({ data: { user: { id: USER_ID } }, error: null });

    const caller = await getActionCaller();

    expect(caller?.userId).toBe(USER_ID);
    expect(mockGetUser).toHaveBeenNthCalledWith(1, "stale-tok");
    expect(mockGetUser).toHaveBeenNthCalledWith(2);
  });

  it("falls back to cookie auth when headers() throws outside a request scope", async () => {
    mockHeaders.mockImplementation(() => {
      throw new Error("headers was called outside a request scope");
    });
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });

    const caller = await getActionCaller();

    expect(caller?.userId).toBe(USER_ID);
    expect(mockGetUser).toHaveBeenCalledWith();
  });

  it("returns null when neither transport authenticates", async () => {
    mockHeaders.mockResolvedValue(headerBag({ authorization: "Bearer stale-tok" }));
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    expect(await getActionCaller()).toBeNull();
  });

  it("marks ADMIN and SUPER_ADMIN callers as privileged", async () => {
    mockGetUserRole.mockResolvedValue("ADMIN");
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });

    const caller = await getActionCaller();

    expect(caller).toEqual({ userId: USER_ID, isPrivileged: true });
  });
});

describe("getDriverForUser", () => {
  it("resolves the driver row via both linkage columns", async () => {
    mockQuery.mockResolvedValue([
      { id: DRIVER_ID, is_active: true, current_shift_id: null },
    ]);

    const driver = await getDriverForUser(USER_ID);

    expect(driver).toEqual({
      id: DRIVER_ID,
      isActive: true,
      currentShiftId: null,
    });
    const [sql, ...params] = mockQuery.mock.calls[0];
    expect(sql).toContain("profile_id = $1::uuid");
    expect(sql).toContain("user_id = $1::uuid");
    expect(sql).toContain("deleted_at IS NULL");
    expect(params).toEqual([USER_ID]);
  });

  it("returns null when the user has no driver row", async () => {
    mockQuery.mockResolvedValue([]);
    expect(await getDriverForUser(USER_ID)).toBeNull();
  });
});

/**
 * Round-trip budget (2026-09-22 field feedback: every driver action is slow
 * since the app moved to a VPS ~150 ms from the database). After the auth
 * user is known, the role lookup and the ownership lookup are independent —
 * they must run concurrently, and the resolved caller must be reusable so an
 * action never re-authenticates.
 */
describe("authorizeDriverAction", () => {
  const mockHeaders = headers as jest.Mock;
  const mockCreateClient = createClient as jest.Mock;
  const mockGetUserRole = getUserRole as jest.Mock;
  const mockGetUser = jest.fn();

  function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  /** Let every already-settled promise continuation run. */
  const flush = () => new Promise((r) => setTimeout(r, 0));

  beforeEach(() => {
    mockCreateClient.mockResolvedValue({ auth: { getUser: mockGetUser } });
    mockHeaders.mockResolvedValue({ get: () => null });
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockGetUserRole.mockResolvedValue("DRIVER");
  });

  it("starts the ownership lookup before the role lookup resolves", async () => {
    const role = deferred<string>();
    mockGetUserRole.mockReturnValue(role.promise);
    mockQuery.mockResolvedValue([{ id: DRIVER_ID }]);

    const pending = authorizeDriverAction(DRIVER_ID);
    await flush();

    // Both lookups are in flight at the same time: one round trip, not two.
    expect(mockGetUserRole).toHaveBeenCalledWith(USER_ID);
    expect(mockQuery).toHaveBeenCalledTimes(1);

    role.resolve("DRIVER");
    await expect(pending).resolves.toEqual({
      allowed: true,
      caller: { userId: USER_ID, isPrivileged: false },
    });
    expect(mockGetUser).toHaveBeenCalledTimes(1);
  });

  it("denies a non-privileged caller who does not own the driver", async () => {
    mockQuery.mockResolvedValue([]);
    await expect(authorizeDriverAction(DRIVER_ID)).resolves.toEqual({
      allowed: false,
      caller: { userId: USER_ID, isPrivileged: false },
    });
  });

  it("allows ADMIN / SUPER_ADMIN on any driver", async () => {
    mockGetUserRole.mockResolvedValue("super_admin");
    mockQuery.mockResolvedValue([]);
    await expect(authorizeDriverAction(DRIVER_ID)).resolves.toEqual({
      allowed: true,
      caller: { userId: USER_ID, isPrivileged: true },
    });
  });

  it("does not let an ownership-lookup failure block a privileged caller", async () => {
    mockGetUserRole.mockResolvedValue("ADMIN");
    mockQuery.mockRejectedValue(new Error("db down"));
    await expect(authorizeDriverAction(DRIVER_ID)).resolves.toMatchObject({
      allowed: true,
    });
  });

  it("propagates an ownership-lookup failure for a non-privileged caller", async () => {
    mockQuery.mockRejectedValue(new Error("db down"));
    await expect(authorizeDriverAction(DRIVER_ID)).rejects.toThrow("db down");
  });

  it("returns no caller and runs no lookups when unauthenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(authorizeDriverAction(DRIVER_ID)).resolves.toEqual({
      allowed: false,
      caller: null,
    });
    expect(mockGetUserRole).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("authenticates while a pending driverId is still being resolved", async () => {
    const driverId = deferred<string | undefined>();
    mockQuery.mockResolvedValue([{ id: DRIVER_ID }]);

    const pending = authorizeDriverAction(driverId.promise);
    await flush();

    // Auth user lookup overlaps the caller's own query (e.g. the shift row).
    expect(mockGetUser).toHaveBeenCalledTimes(1);

    driverId.resolve(DRIVER_ID);
    await expect(pending).resolves.toMatchObject({ allowed: true });
    expect(mockQuery.mock.calls[0]?.[1]).toBe(DRIVER_ID);
  });

  it("treats HELPDESK as non-privileged (ownership still required)", async () => {
    mockGetUserRole.mockResolvedValue("HELPDESK");
    mockQuery.mockResolvedValue([]);
    await expect(authorizeDriverAction(DRIVER_ID)).resolves.toEqual({
      allowed: false,
      caller: { userId: USER_ID, isPrivileged: false },
    });
  });

  it("rejects when a pending driverId rejects, without deciding", async () => {
    await expect(
      authorizeDriverAction(Promise.reject(new Error("shift lookup failed"))),
    ).rejects.toThrow("shift lookup failed");
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("never treats a missing driverId as owned", async () => {
    await expect(authorizeDriverAction(undefined)).resolves.toMatchObject({
      allowed: false,
    });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("backs callerMayActOnDriver", async () => {
    mockQuery.mockResolvedValue([{ id: DRIVER_ID }]);
    await expect(callerMayActOnDriver(DRIVER_ID)).resolves.toBe(true);
    mockQuery.mockResolvedValue([]);
    await expect(callerMayActOnDriver(DRIVER_ID)).resolves.toBe(false);
  });
});

describe("userIsDispatchedDriverForOrder", () => {
  const ORDER_ID = "33333333-3333-4333-8333-333333333333";
  const findDispatch = (
    prisma as unknown as { dispatch: { findFirst: jest.Mock } }
  ).dispatch.findFirst;

  it("is true when the order is dispatched to the user", async () => {
    findDispatch.mockResolvedValue({ id: "dispatch-1" });

    await expect(userIsDispatchedDriverForOrder(USER_ID, ORDER_ID)).resolves.toBe(true);
  });

  it("is false when no dispatch links the user to the order", async () => {
    findDispatch.mockResolvedValue(null);

    await expect(userIsDispatchedDriverForOrder(USER_ID, ORDER_ID)).resolves.toBe(false);
  });

  it("matches the driver and either order table, skipping deleted orders", async () => {
    findDispatch.mockResolvedValue(null);

    await userIsDispatchedDriverForOrder(USER_ID, ORDER_ID);

    expect(findDispatch).toHaveBeenCalledWith({
      where: {
        driverId: USER_ID,
        OR: [
          { cateringRequestId: ORDER_ID, cateringRequest: { deletedAt: null } },
          { onDemandId: ORDER_ID, onDemand: { deletedAt: null } },
        ],
      },
      select: { id: true },
    });
  });

  it("is false without a user or an order", async () => {
    await expect(userIsDispatchedDriverForOrder("", ORDER_ID)).resolves.toBe(false);
    await expect(userIsDispatchedDriverForOrder(USER_ID, "")).resolves.toBe(false);
    expect(findDispatch).not.toHaveBeenCalled();
  });
});

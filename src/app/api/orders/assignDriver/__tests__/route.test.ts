/**
 * Tests for /api/orders/assignDriver route
 *
 * This route is CRITICAL for dispatch operations - assigns drivers to orders.
 *
 * Tests cover:
 * - Authentication validation
 * - Required field validation (orderId, driverId, orderType)
 * - Driver soft-delete validation
 * - Order type handling (catering vs on_demand)
 * - Dispatch creation and update logic
 * - Order status updates
 * - Error handling
 */

import { NextRequest } from "next/server";
import { POST } from "../route";
import { createClient } from "@/utils/supabase/server";
import { getUserRole } from "@/lib/auth";
import { prisma } from "@/utils/prismaDB";
import { validateUserNotSoftDeleted } from "@/lib/soft-delete-handlers";
import { recordAndDispatchLifecycleEvent } from "@/lib/services/partnerWebhookService";
import { broadcastDeliveryStatus } from "@/lib/realtime/server-broadcast";
import * as Sentry from "@sentry/nextjs";
import {
  createPostRequest,
  expectSuccessResponse,
  expectUnauthorized,
  expectValidationError,
  expectForbidden,
  expectServerError,
} from "@/__tests__/helpers/api-test-helpers";

// Mock dependencies
jest.mock("@/utils/supabase/server", () => ({
  createClient: jest.fn(),
}));

// withAuth resolves the caller's role through getUserRole.
jest.mock("@/lib/auth", () => ({ getUserRole: jest.fn() }));

jest.mock("@/utils/prismaDB", () => ({
  prisma: {
    $transaction: jest.fn(),
  },
}));

jest.mock("@/lib/soft-delete-handlers", () => ({
  validateUserNotSoftDeleted: jest.fn(),
  getActiveDriversForDispatch: jest.fn(),
}));

jest.mock("@/lib/services/partnerWebhookService", () => ({
  recordAndDispatchLifecycleEvent: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@sentry/nextjs", () => ({ captureException: jest.fn() }));

jest.mock("@/lib/realtime/server-broadcast", () => ({
  broadcastDeliveryStatus: jest.fn().mockResolvedValue(undefined),
}));

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockPrisma = prisma as any;
const mockGetUserRole = getUserRole as jest.MockedFunction<typeof getUserRole>;
const mockValidateUserNotSoftDeleted = validateUserNotSoftDeleted as jest.MockedFunction<
  typeof validateUserNotSoftDeleted
>;
const mockRecordLifecycle = recordAndDispatchLifecycleEvent as jest.MockedFunction<
  typeof recordAndDispatchLifecycleEvent
>;
const mockSentry = Sentry as unknown as { captureException: jest.Mock };
const mockBroadcast = broadcastDeliveryStatus as jest.MockedFunction<
  typeof broadcastDeliveryStatus
>;

describe("/api/orders/assignDriver", () => {
  const mockUser = {
    id: "test-user-id",
    email: "test@example.com",
  };

  const mockDriver = {
    id: "driver-id",
    name: "Test Driver",
    email: "driver@example.com",
    contactNumber: "555-0100",
  };

  const mockCateringOrder = {
    id: "catering-order-id",
    orderNumber: "CAT001",
    status: "PENDING",
    userId: "client-user-id",
  };

  const mockOnDemandOrder = {
    id: "ondemand-order-id",
    orderNumber: "OND001",
    status: "PENDING",
    userId: "client-user-id",
  };

  const mockDispatch = {
    id: "dispatch-id",
    driverId: mockDriver.id,
    driver: mockDriver,
  };

  beforeEach(() => {
    jest.clearAllMocks();

    // Default: authenticated user
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: jest.fn().mockResolvedValue({
          data: { user: mockUser },
          error: null,
        }),
      },
    } as any);
    mockGetUserRole.mockResolvedValue("ADMIN");

    // Default: driver is valid (not soft-deleted)
    mockValidateUserNotSoftDeleted.mockResolvedValue({
      isValid: true,
      user: mockDriver,
    });
  });

  describe("POST /api/orders/assignDriver", () => {
    describe("Authentication", () => {
      it("should return 401 when user is not authenticated", async () => {
        mockCreateClient.mockResolvedValue({
          auth: {
            getUser: jest.fn().mockResolvedValue({
              data: { user: null },
              error: null,
            }),
          },
        } as any);

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectUnauthorized(response);
      });

      it("should return 401 when auth error occurs", async () => {
        mockCreateClient.mockResolvedValue({
          auth: {
            getUser: jest.fn().mockResolvedValue({
              data: { user: null },
              error: { message: "Invalid token" },
            }),
          },
        } as any);

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectUnauthorized(response);
      });
    });

    describe("Staff role check", () => {
      const assignBody = () => ({
        orderId: mockCateringOrder.id,
        driverId: mockDriver.id,
        orderType: "catering",
      });

      it.each(["CLIENT", "DRIVER", "VENDOR"])("should return 403 for a %s caller", async (role) => {
        mockGetUserRole.mockResolvedValue(role);

        const response = await POST(
          createPostRequest("http://localhost:3000/api/orders/assignDriver", assignBody())
        );

        await expectForbidden(response);
        expect(mockValidateUserNotSoftDeleted).not.toHaveBeenCalled();
        expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      });

      it("should return 403 when the caller has no role", async () => {
        mockGetUserRole.mockResolvedValue(null);

        const response = await POST(
          createPostRequest("http://localhost:3000/api/orders/assignDriver", assignBody())
        );

        await expectForbidden(response);
        expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      });

      it.each(["HELPDESK", "ADMIN", "SUPER_ADMIN"])(
        "should let a %s caller assign a driver",
        async (role) => {
          mockGetUserRole.mockResolvedValue(role);
          mockPrisma.$transaction.mockImplementation(async (callback: any) =>
            callback({
              cateringRequest: {
                findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
                update: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
                findUniqueOrThrow: jest
                  .fn()
                  .mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
              },
              dispatch: {
                findFirst: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue(mockDispatch),
              },
            })
          );

          const response = await POST(
            createPostRequest("http://localhost:3000/api/orders/assignDriver", assignBody())
          );

          await expectSuccessResponse(response, 200);
        }
      );
    });

    describe("Input validation", () => {
      it("should return 400 when orderId is missing", async () => {
        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectValidationError(response, /orderId/);
      });

      it("should return 400 when driverId is missing", async () => {
        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectValidationError(response, /driverId/);
      });

      it("should return 400 when orderType is missing", async () => {
        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
        });

        const response = await POST(request);
        await expectValidationError(response, /orderType/);
      });

      it("should return 400 when all required fields are missing", async () => {
        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {});

        const response = await POST(request);
        await expectValidationError(response);
      });
    });

    describe("Driver validation", () => {
      it("should return 403 when driver is soft-deleted", async () => {
        mockValidateUserNotSoftDeleted.mockResolvedValue({
          isValid: false,
          error: "User account has been deactivated",
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectForbidden(response);
      });

      it("should validate driver using validateUserNotSoftDeleted", async () => {
        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
              update: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
              findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        await POST(request);

        expect(mockValidateUserNotSoftDeleted).toHaveBeenCalledWith(mockDriver.id);
      });
    });

    describe("Catering order assignment", () => {
      it("should create new dispatch for catering order without existing dispatch", async () => {
        const mockDispatchCreate = jest.fn().mockResolvedValue(mockDispatch);

        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
              update: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
              findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: mockDispatchCreate,
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        const data = await expectSuccessResponse(response, 200);

        expect(mockDispatchCreate).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              driverId: mockDriver.id,
              cateringRequestId: mockCateringOrder.id,
            }),
          })
        );
      });

      it("should update existing dispatch for catering order", async () => {
        const existingDispatch = {
          id: "existing-dispatch-id",
          driverId: "old-driver-id",
        };
        const mockDispatchUpdate = jest.fn().mockResolvedValue({
          ...existingDispatch,
          driverId: mockDriver.id,
          driver: mockDriver,
        });

        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
              update: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
              findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(existingDispatch),
              update: mockDispatchUpdate,
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectSuccessResponse(response, 200);

        expect(mockDispatchUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: existingDispatch.id },
            data: { driverId: mockDriver.id },
          })
        );
      });

      it("should update catering order status to ASSIGNED", async () => {
        const mockOrderUpdate = jest.fn().mockResolvedValue({
          ...mockCateringOrder,
          status: "ASSIGNED",
        });

        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
              update: mockOrderUpdate,
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        await POST(request);

        expect(mockOrderUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ status: "ASSIGNED" }),
          })
        );
      });
    });

    describe("On-demand order assignment", () => {
      it("should create new dispatch for on_demand order", async () => {
        const mockDispatchCreate = jest.fn().mockResolvedValue(mockDispatch);

        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            onDemand: {
              findUnique: jest.fn().mockResolvedValue(mockOnDemandOrder),
              update: jest.fn().mockResolvedValue({ ...mockOnDemandOrder, status: "ASSIGNED" }),
              findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockOnDemandOrder, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: mockDispatchCreate,
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockOnDemandOrder.id,
          driverId: mockDriver.id,
          orderType: "on_demand",
        });

        const response = await POST(request);
        await expectSuccessResponse(response, 200);

        expect(mockDispatchCreate).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              driverId: mockDriver.id,
              onDemandId: mockOnDemandOrder.id,
            }),
          })
        );
      });

      it("should update on_demand order status to ASSIGNED", async () => {
        const mockOrderUpdate = jest.fn().mockResolvedValue({
          ...mockOnDemandOrder,
          status: "ASSIGNED",
        });

        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            onDemand: {
              findUnique: jest.fn().mockResolvedValue(mockOnDemandOrder),
              update: mockOrderUpdate,
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockOnDemandOrder.id,
          driverId: mockDriver.id,
          orderType: "on_demand",
        });

        await POST(request);

        expect(mockOrderUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ status: "ASSIGNED" }),
          })
        );
      });
    });

    describe("Delivery mirror upsert", () => {
      it("resurrects a returned/cancelled mirror row on re-assignment", async () => {
        // After a return-to-dispatch the mirror row is CANCELLED + soft-deleted
        // with the old driver. The upsert's update branch must reset it, or the
        // re-assigned order never reappears in the driver's feed.
        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
              update: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
              findUniqueOrThrow: jest
                .fn()
                .mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          });
        });
        mockPrisma.driver = {
          findFirst: jest.fn().mockResolvedValue({ id: "driver-model-id" }),
        };
        mockPrisma.delivery = {
          upsert: jest.fn().mockResolvedValue({ id: "delivery-1" }),
        };

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectSuccessResponse(response, 200);

        expect(mockPrisma.delivery.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { orderNumber: mockCateringOrder.orderNumber },
            update: expect.objectContaining({
              driverId: "driver-model-id",
              status: "ASSIGNED",
              deletedAt: null,
              cancelledAt: null,
              assignedAt: expect.any(Date),
            }),
          })
        );
      });
    });

    describe("Delivery mirror address (REA-344)", () => {
      const orderWithAddress = { ...mockCateringOrder, deliveryAddressId: "address-1" };

      beforeEach(() => {
        mockPrisma.$transaction.mockImplementation(async (callback: any) =>
          callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(orderWithAddress),
              update: jest.fn().mockResolvedValue({ ...orderWithAddress, status: "ASSIGNED" }),
              findUniqueOrThrow: jest
                .fn()
                .mockResolvedValue({ ...orderWithAddress, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          }),
        );
        mockPrisma.driver = {
          findFirst: jest.fn().mockResolvedValue({ id: "driver-model-id" }),
        };
        mockPrisma.address = {
          findFirst: jest.fn().mockResolvedValue({ street1: "123 Main St" }),
        };
        mockPrisma.delivery = {
          upsert: jest.fn().mockResolvedValue({ id: "delivery-1" }),
        };
      });

      const assign = () =>
        POST(
          createPostRequest("http://localhost:3000/api/orders/assignDriver", {
            orderId: orderWithAddress.id,
            driverId: mockDriver.id,
            orderType: "catering",
          }),
        );

      it("creates the mirror row with the order's delivery street, not ''", async () => {
        await expectSuccessResponse(await assign(), 200);

        expect(mockPrisma.address.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({ where: { id: "address-1", deletedAt: null } }),
        );
        expect(mockPrisma.delivery.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ deliveryAddress: "123 Main St" }),
          }),
        );
      });

      it("reports a failed mirror upsert to Sentry and still returns 200", async () => {
        const upsertErr = new Error("upsert failed");
        mockPrisma.delivery.upsert.mockRejectedValue(upsertErr);
        const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

        await expectSuccessResponse(await assign(), 200);

        expect(mockSentry.captureException).toHaveBeenCalledWith(
          upsertErr,
          expect.objectContaining({
            tags: expect.objectContaining({ route: "orders/assignDriver" }),
          }),
        );
        consoleSpy.mockRestore();
      });
    });

    describe("Partner ASSIGNED webhook", () => {
      it("emits the ASSIGNED lifecycle event for a catering assignment", async () => {
        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
              update: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
              findUniqueOrThrow: jest
                .fn()
                .mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        await POST(request);

        expect(mockRecordLifecycle).toHaveBeenCalledTimes(1);
        expect(mockRecordLifecycle).toHaveBeenCalledWith(
          expect.objectContaining({
            orderId: mockCateringOrder.id,
            orderNumber: mockCateringOrder.orderNumber,
            partnerStatus: "ASSIGNED",
            driverStatus: "ASSIGNED",
            changedBy: mockUser.id,
            driver: { name: mockDriver.name, phone: mockDriver.contactNumber },
          })
        );
      });

      it("does NOT emit for an on_demand assignment (partner orders are catering)", async () => {
        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            onDemand: {
              findUnique: jest.fn().mockResolvedValue(mockOnDemandOrder),
              update: jest.fn().mockResolvedValue({ ...mockOnDemandOrder, status: "ASSIGNED" }),
              findUniqueOrThrow: jest
                .fn()
                .mockResolvedValue({ ...mockOnDemandOrder, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockOnDemandOrder.id,
          driverId: mockDriver.id,
          orderType: "on_demand",
        });

        await POST(request);

        expect(mockRecordLifecycle).not.toHaveBeenCalled();
      });
    });

    describe("Realtime ASSIGNED broadcast (REA-344)", () => {
      const mockAssignTx = (order: any, model: "cateringRequest" | "onDemand") => {
        const updatedOrder = { ...order, status: "ASSIGNED", driverStatus: "ASSIGNED" };
        mockPrisma.$transaction.mockImplementation(async (callback: any) =>
          callback({
            [model]: {
              findUnique: jest.fn().mockResolvedValue(order),
              update: jest.fn().mockResolvedValue(updatedOrder),
              findUniqueOrThrow: jest.fn().mockResolvedValue(updatedOrder),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          }),
        );
      };

      it("broadcasts an ASSIGNED delivery status after a catering assignment", async () => {
        mockAssignTx(mockCateringOrder, "cateringRequest");

        const response = await POST(
          createPostRequest("http://localhost:3000/api/orders/assignDriver", {
            orderId: mockCateringOrder.id,
            driverId: mockDriver.id,
            orderType: "catering",
          }),
        );
        await expectSuccessResponse(response, 200);

        expect(mockBroadcast).toHaveBeenCalledTimes(1);
        expect(mockBroadcast).toHaveBeenCalledWith({
          orderId: mockCateringOrder.id,
          orderNumber: mockCateringOrder.orderNumber,
          orderType: "catering",
          driverId: mockDriver.id,
          status: "ASSIGNED",
          driverName: mockDriver.name,
          timestamp: expect.any(String),
        });
      });

      it("broadcasts for an on_demand assignment too", async () => {
        mockAssignTx(mockOnDemandOrder, "onDemand");

        const response = await POST(
          createPostRequest("http://localhost:3000/api/orders/assignDriver", {
            orderId: mockOnDemandOrder.id,
            driverId: mockDriver.id,
            orderType: "on_demand",
          }),
        );
        await expectSuccessResponse(response, 200);

        expect(mockBroadcast).toHaveBeenCalledWith(
          expect.objectContaining({
            orderId: mockOnDemandOrder.id,
            orderType: "on_demand",
            status: "ASSIGNED",
          }),
        );
      });

      it("does NOT broadcast when the assignment fails", async () => {
        mockPrisma.$transaction.mockRejectedValue(new Error("Transaction failed"));

        const response = await POST(
          createPostRequest("http://localhost:3000/api/orders/assignDriver", {
            orderId: mockCateringOrder.id,
            driverId: mockDriver.id,
            orderType: "catering",
          }),
        );
        await expectServerError(response);

        expect(mockBroadcast).not.toHaveBeenCalled();
      });

      it("still returns 200 when the broadcast fails", async () => {
        mockAssignTx(mockCateringOrder, "cateringRequest");
        mockBroadcast.mockRejectedValueOnce(new Error("realtime down"));
        const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

        const response = await POST(
          createPostRequest("http://localhost:3000/api/orders/assignDriver", {
            orderId: mockCateringOrder.id,
            driverId: mockDriver.id,
            orderType: "catering",
          }),
        );
        const data = await expectSuccessResponse(response, 200);
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(data.updatedOrder.status).toBe("ASSIGNED");
        expect(mockBroadcast).toHaveBeenCalledTimes(1);
        expect(consoleSpy).toHaveBeenCalledWith(
          expect.stringContaining("broadcast"),
          expect.any(Error),
        );
        consoleSpy.mockRestore();
      });
    });

    describe("Error handling", () => {
      it("should return 500 for invalid order type", async () => {
        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({});
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "invalid_type",
        });

        const response = await POST(request);
        await expectServerError(response);
      });

      it("should return 500 when order is not found", async () => {
        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(null),
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: "non-existent-order",
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectServerError(response);
      });

      it("should return 500 when database transaction fails", async () => {
        mockPrisma.$transaction.mockRejectedValue(new Error("Transaction failed"));

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectServerError(response);
      });

      it("should handle Prisma errors with code", async () => {
        const prismaError = {
          code: "P2002",
          message: "Unique constraint violation",
          meta: { target: ["driverId"] },
        };
        mockPrisma.$transaction.mockRejectedValue(prismaError);

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        await expectServerError(response);
      });
    });

    describe("Response structure", () => {
      it("should return dispatch and updated order in response", async () => {
        const updatedOrder = { ...mockCateringOrder, status: "ASSIGNED" };

        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
              update: jest.fn().mockResolvedValue(updatedOrder),
              findUniqueOrThrow: jest.fn().mockResolvedValue(updatedOrder),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue(mockDispatch),
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        const data = await expectSuccessResponse(response, 200);

        expect(data).toHaveProperty("updatedOrder");
        expect(data).toHaveProperty("dispatch");
        expect(data.updatedOrder.status).toBe("ASSIGNED");
      });

      it("should include driver info in dispatch response", async () => {
        mockPrisma.$transaction.mockImplementation(async (callback: any) => {
          return callback({
            cateringRequest: {
              findUnique: jest.fn().mockResolvedValue(mockCateringOrder),
              update: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
              findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockCateringOrder, status: "ASSIGNED" }),
            },
            dispatch: {
              findFirst: jest.fn().mockResolvedValue(null),
              create: jest.fn().mockResolvedValue({
                ...mockDispatch,
                driver: {
                  id: mockDriver.id,
                  name: mockDriver.name,
                  email: mockDriver.email,
                  contactNumber: mockDriver.contactNumber,
                },
              }),
            },
          });
        });

        const request = createPostRequest("http://localhost:3000/api/orders/assignDriver", {
          orderId: mockCateringOrder.id,
          driverId: mockDriver.id,
          orderType: "catering",
        });

        const response = await POST(request);
        const data = await expectSuccessResponse(response, 200);

        expect(data.dispatch).toHaveProperty("driver");
        expect(data.dispatch.driver.name).toBe(mockDriver.name);
      });
    });
  });
});

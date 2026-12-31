// src/components/Orders/__tests__/EditOrderButton.test.tsx
/**
 * The admin order detail pages (catering: SingleOrder, on-demand:
 * SingleOnDemandOrder) must both offer "Edit Order" to admin/helpdesk users on
 * non-terminal orders, and open EditOrderDialog with the loaded order so the
 * save goes through the right order-type branch.
 *
 * They also tell a missing order (404) apart from any other load failure.
 */

import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mockPush = jest.fn();
const mockPathname = jest.fn();
const mockParams = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname(),
  useParams: () => mockParams(),
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

jest.mock("framer-motion", () => ({
  motion: {
    div: ({ children, initial, animate, exit, transition, ...props }: any) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

// The on-demand page reads the caller's role from their profile row.
let mockProfileType = "ADMIN";
const mockSupabase = {
  auth: {
    getSession: jest.fn().mockResolvedValue({
      data: { session: { access_token: "mock-token" } },
      error: null,
    }),
    getUser: jest.fn().mockResolvedValue({
      data: { user: { id: "test-user-id" } },
      error: null,
    }),
  },
  from: jest.fn(() => ({
    select: jest.fn(() => ({
      eq: jest.fn(() => ({
        single: jest.fn(() =>
          Promise.resolve({ data: { type: mockProfileType }, error: null }),
        ),
      })),
    })),
  })),
};

jest.mock("@/utils/supabase/client", () => ({
  createClient: jest.fn(() => mockSupabase),
}));

// The catering page reads the caller's role from UserContext.
let mockUserRole: string | null = "admin";
let mockUserId: string | null = "test-user-id";
jest.mock("@/contexts/UserContext", () => ({
  useUser: () => ({ userRole: mockUserRole, user: mockUserId ? { id: mockUserId } : null }),
}));

jest.mock("@/hooks/tracking/useDriverRealtimeLocation", () => ({
  useDriverRealtimeLocation: () => ({ location: null, isConnected: false }),
}));
jest.mock("@/hooks/tracking/useDeliveryStatusRealtime", () => ({
  useDeliveryStatusRealtime: () => ({
    latestStatus: null,
    isConnected: false,
    isConnecting: false,
    error: null,
    reconnect: jest.fn(),
  }),
}));
jest.mock("@/lib/services/brokerSyncService", () => ({
  syncOrderStatusWithBroker: jest.fn(),
}));

// Heavy children are irrelevant to the Quick Actions sidebar.
jest.mock("@/components/Orders/DriverStatus", () => ({
  DriverStatusCard: () => null,
}));
jest.mock("@/components/Orders/OrderStatus", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/Orders/ui/OrderFiles", () => ({
  OrderFilesManager: () => null,
}));
jest.mock("@/components/Orders/ui/OrderDetails", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/Orders/ui/AddressInfo", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/Orders/ui/AdditionalInfo", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/Orders/ui/CustomerInfo", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/Orders/ui/OrderHeader", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/Orders/ui/OrderLocationMap", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/Orders/ui/RealtimeStatusIndicator", () => ({
  RealtimeStatusIndicator: () => null,
}));
jest.mock("@/components/Delivery/DeliveryTimeline", () => ({
  DeliveryTimeline: () => null,
}));
jest.mock("@/components/Orders/ui/DriverAssignmentDialog", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/Orders/ui/EditOrderDialog", () => ({
  __esModule: true,
  default: ({ isOpen, order }: any) =>
    isOpen ? (
      <div
        role="dialog"
        data-testid="edit-order-dialog"
        data-order-type={order.order_type}
        data-order-number={order.orderNumber}
      />
    ) : null,
}));
jest.mock("@/components/Orders/ui/CustomerEditOrderDialog", () => ({
  __esModule: true,
  default: ({ isOpen, order }: any) =>
    isOpen ? (
      <div
        role="dialog"
        data-testid="customer-edit-order-dialog"
        data-order-type={order.order_type}
        data-order-number={order.orderNumber}
      />
    ) : null,
}));

import toast from "react-hot-toast";
import SingleOrder from "@/components/Orders/SingleOrder";
import SingleOnDemandOrder from "@/components/Orders/OnDemand/SingleOnDemandOrder";

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;

const jsonResponse = (status: number, body: unknown) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

/** Answer the order-detail request with `detail`; files/drivers are empty. */
const mockOrderApi = (detail: () => Promise<unknown>) => {
  mockFetch.mockImplementation((url: string) => {
    if (url.includes("?include=dispatch.driver")) return detail();
    return jsonResponse(200, []);
  });
};

const onDemandOrder = (overrides: Record<string, unknown> = {}) => ({
  id: 456,
  orderNumber: "OND001",
  order_type: "on_demand",
  status: "ACTIVE",
  vehicleType: "VAN",
  itemDelivered: "Medical supplies",
  dispatches: [],
  ...overrides,
});

const cateringOrder = (overrides: Record<string, unknown> = {}) => ({
  id: 123,
  orderNumber: "CAT001",
  order_type: "catering",
  status: "ACTIVE",
  dispatches: [],
  ...overrides,
});

const renderOnDemand = (props: { canEditOrder?: boolean } = {}) =>
  render(<SingleOnDemandOrder onDeleteSuccess={jest.fn()} showHeader={false} {...props} />);

const renderCatering = () =>
  render(
    <SingleOrder onDeleteSuccess={jest.fn()} showHeader={false} canEditOrder={true} />,
  );

const editOrderButton = () => screen.queryByRole("button", { name: /Edit Order/i });

beforeEach(() => {
  jest.clearAllMocks();
  mockProfileType = "ADMIN";
  mockUserRole = "admin";
  mockUserId = "test-user-id";
});

describe("Edit Order button on the admin order detail pages", () => {
  describe("on-demand order (SingleOnDemandOrder)", () => {
    beforeEach(() => {
      mockPathname.mockReturnValue("/admin/on-demand-orders/OND001");
      mockParams.mockReturnValue({ order_number: "OND001" });
    });

    it("shows Edit Order to an admin and opens the dialog with the on-demand order", async () => {
      mockOrderApi(() => jsonResponse(200, onDemandOrder()));
      renderOnDemand({ canEditOrder: true });

      const button = await screen.findByRole("button", { name: /Edit Order/i });
      await userEvent.click(button);

      const dialog = screen.getByTestId("edit-order-dialog");
      expect(dialog).toHaveAttribute("data-order-type", "on_demand");
      expect(dialog).toHaveAttribute("data-order-number", "OND001");
    });

    it("shows Edit Order to a helpdesk user from their role alone", async () => {
      mockProfileType = "HELPDESK";
      mockOrderApi(() => jsonResponse(200, onDemandOrder()));
      renderOnDemand();

      expect(
        await screen.findByRole("button", { name: /Edit Order/i }),
      ).toBeInTheDocument();
    });

    it("hides Edit Order from a vendor without the edit permission", async () => {
      mockProfileType = "VENDOR";
      mockOrderApi(() => jsonResponse(200, onDemandOrder()));
      renderOnDemand();

      await screen.findByRole("heading", { name: "Quick Actions" });
      await waitFor(() => expect(mockSupabase.from).toHaveBeenCalled());
      expect(editOrderButton()).not.toBeInTheDocument();
    });

    it("hides Edit Order on a terminal (completed) order", async () => {
      mockOrderApi(() => jsonResponse(200, onDemandOrder({ status: "COMPLETED" })));
      renderOnDemand({ canEditOrder: true });

      await screen.findByRole("heading", { name: "Quick Actions" });
      expect(editOrderButton()).not.toBeInTheDocument();
    });

    it("shows Order Not Found when the order does not exist (404)", async () => {
      mockOrderApi(() => jsonResponse(404, { message: "Order not found" }));
      renderOnDemand({ canEditOrder: true });

      expect(
        await screen.findByRole("heading", { name: "Order Not Found" }),
      ).toBeInTheDocument();
      // #882: the card already explains a missing order.
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("shows a load error, not Order Not Found, when the request fails otherwise", async () => {
      mockOrderApi(() => jsonResponse(500, { message: "boom" }));
      renderOnDemand({ canEditOrder: true });

      expect(
        await screen.findByRole("heading", { name: "Unable to Load Order" }),
      ).toBeInTheDocument();
      expect(toast.error).toHaveBeenCalledWith("Failed to load order details");
      expect(
        screen.queryByRole("heading", { name: "Order Not Found" }),
      ).not.toBeInTheDocument();
    });
  });

  describe("catering order (SingleOrder)", () => {
    beforeEach(() => {
      mockPathname.mockReturnValue("/admin/catering-orders/CAT001");
      mockParams.mockReturnValue({ order_number: "CAT001" });
    });

    it("hides Edit Order while role is still loading, even with canEditOrder=true", async () => {
      mockUserRole = null; // role not yet resolved
      mockOrderApi(() => jsonResponse(200, cateringOrder()));
      renderCatering();

      await screen.findByRole("heading", { name: "Quick Actions" });
      expect(editOrderButton()).not.toBeInTheDocument();
    });

    it("still shows Edit Order and opens the dialog with the catering order", async () => {
      mockOrderApi(() => jsonResponse(200, cateringOrder()));
      renderCatering();

      const button = await screen.findByRole("button", { name: /Edit Order/i });
      await userEvent.click(button);

      expect(screen.getByTestId("edit-order-dialog")).toHaveAttribute(
        "data-order-type",
        "catering",
      );
    });

    it("shows Order Not Found when the order does not exist (404)", async () => {
      mockOrderApi(() => jsonResponse(404, { message: "Order not found" }));
      renderCatering();

      expect(
        await screen.findByRole("heading", { name: "Order Not Found" }),
      ).toBeInTheDocument();
      // #882: the card already explains a missing order.
      expect(toast.error).not.toHaveBeenCalled();
      // #892: the admin area has no site header, so no header offset.
      const shell = screen.getByTestId("order-state-shell");
      expect(shell).toHaveClass("pt-8");
      expect(shell).not.toHaveClass("pt-36");
    });

    it("shows a load error, not Order Not Found, when the request fails otherwise", async () => {
      mockOrderApi(() => Promise.reject(new TypeError("Failed to fetch")));
      renderCatering();

      expect(
        await screen.findByRole("heading", { name: "Unable to Load Order" }),
      ).toBeInTheDocument();
      expect(toast.error).toHaveBeenCalledWith("Failed to load order details");
      expect(
        screen.queryByRole("heading", { name: "Order Not Found" }),
      ).not.toBeInTheDocument();
    });
  });

  // -----------------------------------------------------------------------
  // Customer edit (vendor / client) on catering orders
  // -----------------------------------------------------------------------

  describe("customer edit on catering order (SingleOrder)", () => {
    beforeEach(() => {
      mockPathname.mockReturnValue("/order-status/CAT001");
      mockParams.mockReturnValue({ order_number: "CAT001" });
    });

    // #827: off the admin area the site header overlays the top of the page, so
    // the not-found, error and loading screens need the same top offset as the
    // loaded order (pt-16 + mt-20) and a height that keeps the footer away.
    it("keeps the Order Not Found card clear of the site header", async () => {
      mockUserRole = "client";
      mockOrderApi(() => jsonResponse(404, { message: "Order not found" }));
      render(<SingleOrder onDeleteSuccess={jest.fn()} showHeader={true} />);

      await screen.findByRole("heading", { name: "Order Not Found" });
      const shell = screen.getByTestId("order-state-shell");
      expect(shell).toHaveClass("pt-36", "pb-16", "min-h-[70vh]");
    });

    it("keeps the load error card clear of the site header", async () => {
      mockUserRole = "client";
      mockOrderApi(() => Promise.reject(new TypeError("Failed to fetch")));
      render(<SingleOrder onDeleteSuccess={jest.fn()} showHeader={true} />);

      await screen.findByRole("heading", { name: "Unable to Load Order" });
      expect(screen.getByTestId("order-state-shell")).toHaveClass("pt-36");
    });

    it("keeps the loading skeleton clear of the site header", async () => {
      mockUserRole = "client";
      mockOrderApi(() => new Promise(() => {}));
      render(<SingleOrder onDeleteSuccess={jest.fn()} showHeader={true} />);

      expect(await screen.findByTestId("order-skeleton")).toHaveClass("pt-36");
    });

    // #892: the offset follows the layout, not the role. An admin on this
    // route sees the site header too.
    it("keeps the not-found card clear of the site header for admins too", async () => {
      mockUserRole = "admin";
      mockOrderApi(() => jsonResponse(404, { message: "Order not found" }));
      render(<SingleOrder onDeleteSuccess={jest.fn()} showHeader={true} />);

      await screen.findByRole("heading", { name: "Order Not Found" });
      expect(screen.getByTestId("order-state-shell")).toHaveClass("pt-36");
    });

    it("vendor owner sees Edit Order and gets the customer dialog", async () => {
      mockUserRole = "vendor";
      mockUserId = "vendor-owner-id";
      mockOrderApi(() =>
        jsonResponse(200, cateringOrder({ userId: "vendor-owner-id" })),
      );
      render(
        <SingleOrder
          onDeleteSuccess={jest.fn()}
          showHeader={false}
          canEditOrder={false}
        />,
      );

      const button = await screen.findByRole("button", { name: /Edit Order/i });
      await userEvent.click(button);

      expect(screen.getByTestId("customer-edit-order-dialog")).toBeInTheDocument();
      expect(screen.queryByTestId("edit-order-dialog")).not.toBeInTheDocument();
    });

    it("client owner sees Edit Order and gets the customer dialog", async () => {
      mockUserRole = "client";
      mockUserId = "client-owner-id";
      mockOrderApi(() =>
        jsonResponse(200, cateringOrder({ userId: "client-owner-id" })),
      );
      render(
        <SingleOrder
          onDeleteSuccess={jest.fn()}
          showHeader={false}
          canEditOrder={false}
        />,
      );

      const button = await screen.findByRole("button", { name: /Edit Order/i });
      await userEvent.click(button);

      expect(screen.getByTestId("customer-edit-order-dialog")).toBeInTheDocument();
    });

    it("vendor who is not the owner sees no Edit Order button", async () => {
      mockUserRole = "vendor";
      mockUserId = "different-vendor";
      mockOrderApi(() =>
        jsonResponse(200, cateringOrder({ userId: "vendor-owner-id" })),
      );
      render(
        <SingleOrder
          onDeleteSuccess={jest.fn()}
          showHeader={false}
          canEditOrder={false}
        />,
      );

      await screen.findByRole("heading", { name: "Quick Actions" });
      expect(editOrderButton()).not.toBeInTheDocument();
    });

    it("owner on a picked-up order sees no Edit Order button", async () => {
      mockUserRole = "vendor";
      mockUserId = "vendor-owner-id";
      mockOrderApi(() =>
        jsonResponse(
          200,
          cateringOrder({
            userId: "vendor-owner-id",
            driverStatus: "PICKED_UP",
          }),
        ),
      );
      render(
        <SingleOrder
          onDeleteSuccess={jest.fn()}
          showHeader={false}
          canEditOrder={false}
        />,
      );

      await screen.findByRole("heading", { name: "Quick Actions" });
      expect(editOrderButton()).not.toBeInTheDocument();
    });

    it("owner on an ASSIGNED order (driver assigned, not yet picked up) sees no Edit Order button", async () => {
      mockUserRole = "vendor";
      mockUserId = "vendor-owner-id";
      mockOrderApi(() =>
        jsonResponse(
          200,
          cateringOrder({
            userId: "vendor-owner-id",
            status: "ACTIVE",
            driverStatus: "ASSIGNED",
          }),
        ),
      );
      render(
        <SingleOrder
          onDeleteSuccess={jest.fn()}
          showHeader={false}
          canEditOrder={false}
        />,
      );

      await screen.findByRole("heading", { name: "Quick Actions" });
      expect(editOrderButton()).not.toBeInTheDocument();
    });

    it("admin still gets the full edit dialog, not the customer dialog", async () => {
      mockUserRole = "admin";
      mockUserId = "admin-id";
      mockOrderApi(() => jsonResponse(200, cateringOrder()));
      renderCatering();

      const button = await screen.findByRole("button", { name: /Edit Order/i });
      await userEvent.click(button);

      expect(screen.getByTestId("edit-order-dialog")).toBeInTheDocument();
      expect(
        screen.queryByTestId("customer-edit-order-dialog"),
      ).not.toBeInTheDocument();
    });
  });
});

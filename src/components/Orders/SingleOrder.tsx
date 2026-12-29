// src/components/Orders/SingleOrder.tsx

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ClipboardList,
  AlertCircle,
  Truck,
  User,
  Calendar,
  MapPin,
  FileText,
  ChevronUp,
  ChevronDown,
  Clock,
  Package,
  Phone,
  Mail,
  Pencil,
} from "lucide-react";
import toast from "react-hot-toast";
import { DriverStatusCard } from "./DriverStatus";
import { DeliveryRecipient } from "./DeliveryRecipient";
import OrderHeader from "./ui/OrderHeader";
import OrderDetails from "./ui/OrderDetails";
import AddressInfo from "./ui/AddressInfo";
import CustomerInfo from "./ui/CustomerInfo";
import AdditionalInfo from "./ui/AdditionalInfo";
import PartnerOrderDetails, { hasPartnerOrderDetails } from "./ui/PartnerOrderDetails";
import { currentManifestFileUrl } from "@/types/partner-order";
import DriverAssignmentDialog from "./ui/DriverAssignmentDialog";
import EditOrderDialog from "./ui/EditOrderDialog";
import CustomerEditOrderDialog from "./ui/CustomerEditOrderDialog";
import OrderLocationMap from "./ui/OrderLocationMap";
import { TERMINAL_STATUSES } from "@/app/api/orders/[order_number]/schemas";
import { getCustomerEditBlockReason } from "@/lib/orders/customer-order-edit";
import OrderStatusCard from "./OrderStatus";
import { usePathname, useRouter, useParams } from "next/navigation";
import { OrderFilesManager } from "./ui/OrderFiles";
import { ProofOfDeliveryPanel } from "./ui/ProofOfDeliveryPanel";
import {
  Driver,
  Order,
  OrderStatus,
  OrderType,
  VehicleType,
  DriverStatus,
} from "@/types/order";
import { Skeleton } from "@/components/ui/skeleton";
import { FileUpload } from "@/types/file";
import { createClient } from "@/utils/supabase/client";
import { syncOrderStatusWithBroker } from "@/lib/services/brokerSyncService";
import { UserType } from "@/types/user";
import { useUser } from "@/contexts/UserContext";
import { decodeOrderNumber } from "@/utils/order";
import { getCloudinaryUrl } from "@/lib/cloudinary";
import { orderTimezone, timezoneAbbreviation } from "@/lib/utils/address-timezone";
import { useDriverRealtimeLocation } from "@/hooks/tracking/useDriverRealtimeLocation";
import { useDeliveryStatusRealtime } from "@/hooks/tracking/useDeliveryStatusRealtime";
import { RealtimeStatusIndicator } from "./ui/RealtimeStatusIndicator";
import { DeliveryTimeline } from "@/components/Delivery/DeliveryTimeline";

// Make sure the bucket name is user-assets
const STORAGE_BUCKET = "user-assets";

interface SingleOrderProps {
  onDeleteSuccess: () => void;
  showHeader?: boolean;
  // Granular permission props for role-based functionality
  canAssignDriver?: boolean;
  canUpdateDriverStatus?: boolean;
  canDeleteOrder?: boolean;
  canEditOrder?: boolean;
  // Granular visibility props for order information
  canViewOrderTitle?: boolean;
  canViewOrderStatus?: boolean;
  canViewOrderNumber?: boolean;
  canViewDeliveryDate?: boolean;
  canViewDeliveryTime?: boolean;
}

// Enhanced status config with more detailed styling
const statusConfig = {
  active: {
    className:
      "bg-gradient-to-r from-amber-50 to-amber-100 text-amber-800 border border-amber-200",
    icon: <AlertCircle className="mr-1 h-3 w-3" />,
    color: "amber",
  },
  assigned: {
    className:
      "bg-gradient-to-r from-blue-50 to-blue-100 text-blue-800 border border-blue-200",
    icon: <Truck className="mr-1 h-3 w-3" />,
    color: "blue",
  },
  cancelled: {
    className:
      "bg-gradient-to-r from-red-50 to-red-100 text-red-800 border border-red-200",
    icon: <AlertCircle className="mr-1 h-3 w-3" />,
    color: "red",
  },
  completed: {
    className:
      "bg-gradient-to-r from-emerald-50 to-emerald-100 text-emerald-800 border border-emerald-200",
    icon: <ClipboardList className="mr-1 h-3 w-3" />,
    color: "emerald",
  },
};

const getStatusConfig = (status: string) => {
  return (
    statusConfig[status as keyof typeof statusConfig] || {
      className:
        "bg-gradient-to-r from-gray-50 to-gray-100 text-gray-800 border border-gray-200",
      icon: null,
      color: "gray",
    }
  );
};

// Modern loading skeleton
const OrderSkeleton: React.FC<{ topPadding?: string }> = ({
  topPadding = "pt-8",
}) => (
  <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-slate-50">
    <div
      data-testid="order-skeleton"
      className={`container mx-auto px-6 pb-8 ${topPadding}`}
    >
      {/* Header Skeleton */}
      <div className="mb-8">
        <Skeleton className="mb-4 h-12 w-80" />
        <Skeleton className="h-6 w-60" />
      </div>

      {/* Main Content Skeleton */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="space-y-8 lg:col-span-2">
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
        <div className="space-y-6">
          <Skeleton className="h-80 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  </div>
);

const SingleOrder: React.FC<SingleOrderProps> = ({
  onDeleteSuccess,
  showHeader = true,
  canAssignDriver = false,
  canUpdateDriverStatus = false,
  canDeleteOrder = false,
  canEditOrder = false,
  // Granular visibility props with default values
  canViewOrderTitle = false,
  canViewOrderStatus = false,
  canViewOrderNumber = false,
  canViewDeliveryDate = false,
  canViewDeliveryTime = false,
}) => {
  const [order, setOrder] = useState<Order | null>(null);
  // Order times are entered and shown in the pickup address zone (PT/CT), never the browser zone.
  const orderZone = orderTimezone(order);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  // Why the order is missing: "not_found" only for a 404, "failed" otherwise.
  const [loadError, setLoadError] = useState<"not_found" | "failed" | null>(
    null,
  );
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [isDriverDialogOpen, setIsDriverDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isCustomerEditDialogOpen, setIsCustomerEditDialogOpen] = useState(false);
  const [isDriverAssigned, setIsDriverAssigned] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<string | null>(null);
  const [driverInfo, setDriverInfo] = useState<Driver | null>(null);
  const [files, setFiles] = useState<FileUpload[]>([]);
  const [forceCloseDialog, setForceCloseDialog] = useState(false);

  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();

  // Extract order number from URL params with proper decoding for slashes
  const orderNumber = (() => {
    if (params?.order_number) {
      const rawOrderNumber = Array.isArray(params.order_number)
        ? params.order_number[0]
        : params.order_number;

      if (rawOrderNumber) {
        return decodeOrderNumber(rawOrderNumber);
      }
    }

    // Fallback to pathname parsing for non-dynamic routes
    return decodeURIComponent((pathname ?? "").split("/").pop() || "");
  })();
  const supabase = createClient();
  const { user, userRole } = useUser();

  // Cache session per mount cycle to reduce auth lock contention
  const sessionRef = React.useRef<{ session: any; fetchedAt: number } | null>(null);
  const getValidSession = useCallback(async () => {
    const now = Date.now();
    // Reuse cached session if less than 60 seconds old
    if (sessionRef.current && (now - sessionRef.current.fetchedAt) < 60000) {
      return sessionRef.current.session;
    }
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session) {
      return null;
    }
    sessionRef.current = { session, fetchedAt: now };
    return session;
  }, [supabase.auth]);
  const userRoles = useMemo(() => ({
    isAdmin: userRole === UserType.ADMIN,
    isSuperAdmin: userRole === UserType.SUPER_ADMIN,
    isHelpdesk: userRole === UserType.HELPDESK,
    isVendor: userRole === UserType.VENDOR,
    isClient: userRole === UserType.CLIENT,
    isDriver: userRole === UserType.DRIVER,
  }), [userRole]);
  const rolesLoaded = userRole !== null;

  // Real-time driver location tracking using Supabase Realtime (WebSocket)
  // This provides instant updates like the admin tracking dashboard
  const isActiveOrder = order?.status && !['COMPLETED', 'CANCELLED', 'DELIVERED'].includes(order.status);
  const { location: realtimeLocation, isConnected: isRealtimeConnected } = useDriverRealtimeLocation({
    driverProfileId: driverInfo?.id,
    enabled: !!driverInfo?.id && !!isActiveOrder,
    onLocationUpdate: (loc) => {
      console.log('[SingleOrder] Realtime location update:', loc.lat, loc.lng);
    },
  });

  // Combine realtime location with format expected by map component
  const driverLocation = realtimeLocation ? {
    lat: realtimeLocation.lat,
    lng: realtimeLocation.lng,
  } : null;

  // Stagger the second channel subscription to prevent simultaneous auth lock contention
  const [secondChannelReady, setSecondChannelReady] = useState(false);
  useEffect(() => {
    if (isRealtimeConnected) {
      // Second channel connects once first channel is established
      setSecondChannelReady(true);
    } else if (isActiveOrder && order?.id) {
      // Fallback: enable after 2s delay if first channel hasn't connected yet
      const timer = setTimeout(() => setSecondChannelReady(true), 2000);
      return () => clearTimeout(timer);
    }
  }, [isRealtimeConnected, isActiveOrder, order?.id]);

  // Real-time delivery status tracking using Supabase Realtime (WebSocket)
  // This allows helpdesk, vendor, and client users to see status changes instantly
  const {
    latestStatus: realtimeDeliveryStatus,
    isConnected: isStatusConnected,
    isConnecting: isStatusConnecting,
    error: statusError,
    reconnect: reconnectStatus,
  } = useDeliveryStatusRealtime({
    orderId: order?.id,
    enabled: !!order?.id && !!isActiveOrder && secondChannelReady,
    showNotifications: true,
    onStatusUpdate: (payload) => {
      console.log('[SingleOrder] Realtime delivery status update:', payload.status);
      // Use functional state update to avoid stale closures overwriting
      // deliveryTimestamps that were just set by the PATCH response.
      setOrder((prev) => {
        if (!prev || payload.orderId !== prev.id) return prev;
        return {
          ...prev,
          driverStatus: payload.status as DriverStatus,
        };
      });
      // A new assignment carries no driver details: reload the order in place
      // so the driver card fills in without a page refresh (REA-344). Runs
      // after render, so fetchOrderDetails (declared below) is defined.
      if (payload.status === "ASSIGNED" && payload.orderId === order?.id) {
        void fetchOrderDetails({ silent: true });
      }
    },
  });

  // Check for bucket existence but don't try to create it (requires admin privileges)
  const ensureStorageBucketExists = useCallback(async () => {
    try {
      const session = await getValidSession();

      if (!session) {
        console.error("Authentication error: no session");
        return;
      }

      // Check if the bucket exists
      const { data: buckets, error: bucketsError } =
        await supabase.storage.listBuckets();

      if (bucketsError) {
        console.error("Error listing buckets:", bucketsError.message);

        // Don't try to create the bucket - just log the error
        if (bucketsError.message.includes("permission")) {
          // Permission error listing buckets - this is expected for non-admin users
        }
        return;
      }

      // Just check if the bucket exists, don't try to create it
      const bucketExists =
        buckets &&
        Array.isArray(buckets) &&
        buckets.some((bucket) => bucket.name === STORAGE_BUCKET);

      if (!bucketExists) {
        // Test accessing the bucket to see if it's actually accessible
        const { data, error: accessError } = await supabase.storage
          .from(STORAGE_BUCKET)
          .list();

        if (accessError) {
          if (accessError.message.includes("not found")) {
            console.error(
              `Bucket '${STORAGE_BUCKET}' does not exist or is not accessible`,
            );
            toast.error(
              "File storage is not configured properly. Please contact support.",
            );
          } else {
          }
        } else {
        }
      } else {
      }
    } catch (error) {
      console.error("Error checking storage bucket:", error);
    }
  }, [supabase, getValidSession]);

  // `silent` reloads in place (realtime updates): no loading skeleton, and a
  // failure keeps the order already on screen with no toast or redirect.
  const fetchOrderDetails = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!orderNumber) {
      console.error("No order number available");
      setIsLoading(false);
      return;
    }

    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
    }

    try {
      const session = await getValidSession();

      if (!session) {
        if (silent) return;
        toast.error("Authentication error. Please try logging in again.");
        router.push("/sign-in");
        return;
      }

      // Fetch order details with auth header
      const orderResponse = await fetch(
        `/api/orders/${encodeURIComponent(orderNumber)}?include=dispatch.driver`,
        {
          credentials: "include",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
          },
        },
      );

      if (!orderResponse.ok) {
        // Get more detailed error information
        let errorText = "";
        try {
          const errorData = await orderResponse.json();
          errorText = JSON.stringify(errorData);

          // If unauthorized, redirect to login
          if (orderResponse.status === 401 && !silent) {
            toast.error("Session expired. Please log in again.");
            router.push("/sign-in");
            return;
          }
        } catch (parseError) {
          errorText = "Could not parse error response";
        }

        console.error(
          `Order API error (${orderResponse.status}): ${errorText}`,
        );
        if (!silent) {
          setLoadError(orderResponse.status === 404 ? "not_found" : "failed");
        }
        throw new Error(
          `HTTP error! status: ${orderResponse.status}, details: ${errorText}`,
        );
      }

      const orderData = await orderResponse.json();

      // Transform the data to match our types
      const transformedOrder: Order = {
        ...orderData,
        // Ensure required fields for OnDemand orders
        ...(orderData.order_type === "on_demand" && {
          vehicleType: orderData.vehicleType || VehicleType.CAR,
        }),
        id: String(orderData.id),
      };

      setOrder(transformedOrder);

      // Set driver info if available
      
      if (orderData.dispatches?.length > 0 && orderData.dispatches[0]?.driver) {
                setDriverInfo(orderData.dispatches[0].driver);
        setIsDriverAssigned(true);
      } else {
                setDriverInfo(null);
        setIsDriverAssigned(false);
      }

      // Fetch files with improved error handling
      try {
        const filesResponse = await fetch(
          `/api/orders/${encodeURIComponent(orderNumber)}/files`,
          {
            credentials: "include",
            headers: {
              Authorization: `Bearer ${session.access_token}`,
              "Content-Type": "application/json",
            },
          },
        );

        if (!filesResponse.ok) {
          throw new Error("Failed to fetch files");
        }

        const filesData = await filesResponse.json();

        const filesArray = Array.isArray(filesData)
          ? filesData
          : Object.values(filesData);
        const transformedFiles = filesArray.map(
          (file: {
            id: string;
            fileName: string;
            fileType: string | null;
            fileSize: number;
            fileUrl: string;
            entityType: string;
            entityId: string;
            category?: string;
            uploadedAt: string | null;
            updatedAt: string | null;
            userId?: string;
            cateringRequestId?: number;
            onDemandId?: number;
            isTemporary?: boolean;
          }): FileUpload => ({
            ...file,
            uploadedAt: file.uploadedAt
              ? new Date(file.uploadedAt)
              : new Date(),
            updatedAt: file.updatedAt ? new Date(file.updatedAt) : new Date(),
            cateringRequestId: file.cateringRequestId
              ? Number(file.cateringRequestId)
              : undefined,
            onDemandId: file.onDemandId ? Number(file.onDemandId) : undefined,
            isTemporary: file.isTemporary || false,
          }),
        );

        setFiles(transformedFiles);
      } catch (fileError) {
        console.error("Error fetching files:", fileError);
        if (!silent) {
          toast.error("Failed to load order files");
        }
      }
    } catch (error) {
      console.error("Error fetching order:", error);
      // Log more details about the error
      if (error instanceof Error) {
        console.error("Error message:", error.message);
        console.error("Error stack:", error.stack);
      }
      if (!silent) {
        setLoadError((current) => current ?? "failed");
        toast.error("Failed to load order details");
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, [
    orderNumber,
    getValidSession,
    router,
    setIsLoading,
    setOrder,
    setDriverInfo,
    setIsDriverAssigned,
    setFiles,
  ]);

  // Fetch order details on mount
  useEffect(() => {
    fetchOrderDetails();
    ensureStorageBucketExists(); // Add this line to check the bucket on mount
  }, [fetchOrderDetails, ensureStorageBucketExists]);

  // Fetch drivers on mount - only for non-VENDOR users
  // Wait for rolesLoaded to ensure we know the user's role before making the API call
  useEffect(() => {
    const fetchDrivers = async () => {
      // Wait for roles to be loaded before checking
      if (!rolesLoaded) {
        return;
      }

      // Skip driver fetching for VENDOR users since they don't have access to driver data
      if (userRoles.isVendor) {
        return;
      }

      try {
        const session = await getValidSession();

        if (!session) {
          toast.error("Authentication error. Please try logging in again.");
          router.push("/sign-in");
          return;
        }

        const response = await fetch("/api/drivers", {
          credentials: "include",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
          },
        });
        if (response.ok) {
          const data = await response.json();
          setDrivers(data);
        } else {
          if (response.status === 401) {
            toast.error("Session expired. Please log in again.");
            router.push("/sign-in");
            return;
          }
          if (response.status === 403) {
            // For 403 errors, silently skip driver loading instead of showing an error
            return;
          }
          console.error("Failed to fetch drivers");
          toast.error("Failed to load available drivers");
        }
      } catch (error) {
        console.error("Error fetching drivers:", error);
        toast.error("An error occurred while loading drivers");
      }
    };

    fetchDrivers();
  }, [setDrivers, getValidSession, router, rolesLoaded, userRoles.isVendor]);

  const handleOpenDriverDialog = () => {
    setIsDriverDialogOpen(true);
    if (driverInfo) {
      setSelectedDriver(driverInfo.id);
    }
  };

  const handleAssignOrEditDriver = async () => {
    if (!order || !selectedDriver) {
            return;
    }


    try {
      const session = await getValidSession();

      if (!session) {
        toast.error("Authentication error. Please try logging in again.");
        router.push("/sign-in");
        return;
      }

            const response = await fetch("/api/orders/assignDriver", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          orderId: order.id,
          driverId: selectedDriver,
          orderType:
            order.order_type === "on_demand" ? "on_demand" : "catering",
        }),
      });

      
      if (!response.ok) {
        console.error("❌ API call failed with status:", response.status);
        if (response.status === 401) {
          toast.error("Session expired. Please log in again.");
          router.push("/sign-in");
          return;
        }

        // Get error details
        let errorText = "";
        try {
          const errorData = await response.json();
          errorText = errorData.error || errorData.message || "";
          console.error("❌ API Error details:", errorData);
        } catch (parseError) {
          errorText = "";
          console.error("❌ Failed to parse error response:", parseError);
        }

        throw new Error(
          `Failed to assign/edit driver: ${errorText || response.statusText}`,
        );
      }

      const result = await response.json();
      
      // Close the dialog first
                  setIsDriverDialogOpen(false);
      
      // Wait for the order details to refresh after closing
            await fetchOrderDetails();

      // Add a small delay to ensure state updates are processed
      await new Promise((resolve) => setTimeout(resolve, 100));
      
      toast.success(
        isDriverAssigned
          ? "Driver updated successfully!"
          : "Driver assigned successfully!",
      );
    } catch (error) {
      console.error("❌ Failed to assign/edit driver:", error);
      console.error("❌ Error details:", {
        message: error instanceof Error ? error.message : "Unknown error",
        stack: error instanceof Error ? error.stack : undefined,
        error,
      });
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to assign/edit driver. Please try again.",
      );
    }
  };

  const handleDriverSelection = (driverId: string) => {
    setSelectedDriver(driverId);
  };

  const updateDriverStatus = async (newStatus: DriverStatus) => {
    if (!order) return;

    // Map DriverStatus to the deliveryTimestamps field name
    const STATUS_TO_TIMESTAMP_FIELD: Record<string, string> = {
      [DriverStatus.ASSIGNED]: "assignedAt",
      [DriverStatus.EN_ROUTE_TO_VENDOR]: "enRouteToVendorAt",
      [DriverStatus.ARRIVED_AT_VENDOR]: "arrivedAtVendorAt",
      [DriverStatus.PICKED_UP]: "pickedUpAt",
      [DriverStatus.EN_ROUTE_TO_CLIENT]: "enRouteAt",
      [DriverStatus.ARRIVED_TO_CLIENT]: "arrivedAtClientAt",
      [DriverStatus.COMPLETED]: "deliveredAt",
    };

    const clickedAt = new Date().toISOString();

    try {
      const session = await getValidSession();

      if (!session) {
        toast.error("Authentication error. Please try logging in again.");
        router.push("/sign-in");
        return;
      }

      const response = await fetch(
        `/api/orders/${encodeURIComponent(order.orderNumber)}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
          },
          credentials: "include",
          // Resetting to ASSIGNED is the staff "undo an accidental start"
          // path — roll the order status back with it so the whole order
          // returns to its pre-start state.
          body: JSON.stringify(
            newStatus === DriverStatus.ASSIGNED
              ? { driverStatus: newStatus, status: "ASSIGNED" }
              : { driverStatus: newStatus },
          ),
        },
      );

      if (!response.ok) {
        if (response.status === 401) {
          toast.error("Session expired. Please log in again.");
          router.push("/sign-in");
          return;
        }

        let errorText = "";
        try {
          const errorData = await response.json();
          errorText = errorData.error || errorData.message || "";
        } catch (parseError) {
          errorText = "";
        }

        throw new Error(
          `Failed to update driver status: ${errorText || response.statusText}`,
        );
      }

      const updatedOrder = await response.json();

      // Merge deliveryTimestamps: combine the current state's timestamps
      // with those from the API response (which should have all of them).
      // Also set the clicked timestamp as a fallback in case the API's
      // Delivery upsert silently failed.
      const tsField = STATUS_TO_TIMESTAMP_FIELD[newStatus];

      setOrder((prev) => {
        const prevTimestamps = (prev as any)?.deliveryTimestamps ?? {};
        const apiTimestamps = (updatedOrder as any).deliveryTimestamps ?? {};
        const mergedTimestamps = { ...prevTimestamps, ...apiTimestamps };
        if (tsField && !mergedTimestamps[tsField]) {
          mergedTimestamps[tsField] = clickedAt;
        }
        return { ...updatedOrder, deliveryTimestamps: mergedTimestamps } as Order;
      });
      toast.success("Driver status updated successfully!");

      if (newStatus === DriverStatus.COMPLETED) {
        await handleOrderStatusChange(OrderStatus.COMPLETED);
      }
    } catch (error) {
      console.error("Error updating driver status:", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to update driver status. Please try again.",
      );
    }
  };

  const handleOrderStatusChange = async (newStatus: OrderStatus) => {
    if (!order) return;

    const internalUpdatePromise = async () => {
      const session = await getValidSession();

      if (!session) {
        toast.error("Authentication error. Please try logging in again.");
        router.push("/sign-in");
        return;
      }

      const response = await fetch(
        `/api/orders/${encodeURIComponent(order.orderNumber)}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({ status: newStatus }),
        },
      );

      if (!response.ok) {
        if (response.status === 401) {
          toast.error("Session expired. Please log in again.");
          router.push("/sign-in");
          return;
        }

        let errorText = "";
        try {
          const errorData = await response.json();
          errorText = errorData.error || errorData.message || "";
        } catch (parseError) {
          errorText = "";
        }
        throw new Error(
          `Failed to update internal order status: ${errorText || response.statusText}`,
        );
      }
      const updatedOrderData = await response.json();
      return updatedOrderData as Order;
    };

    try {
      // Perform internal update first
      const updatedOrder = await internalUpdatePromise();
      if (!updatedOrder) return;

      // Preserve deliveryTimestamps from the current state if the API
      // response doesn't include them (status-only updates may omit them).
      setOrder((prev) => {
        const merged = { ...updatedOrder } as any;
        if (!merged.deliveryTimestamps && (prev as any)?.deliveryTimestamps) {
          merged.deliveryTimestamps = (prev as any).deliveryTimestamps;
        }
        return merged as Order;
      });
      toast.success("Order status updated successfully!");

      // Sync with Broker
      await syncOrderStatusWithBroker(updatedOrder, newStatus);
    } catch (error) {
      // Error during internal update
      console.error("Error updating internal order status:", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to update order status. Please try again.",
      );
    }
  };


  const userCanEditOrder = () => {
    return userRoles.isAdmin || userRoles.isSuperAdmin || userRoles.isHelpdesk;
  };

  // Derive edit mode: "full" for admin/helpdesk, "customer" for owner
  // vendor/client, null otherwise.
  type EditMode = "full" | "customer" | null;
  const editMode: EditMode = (() => {
    if (!rolesLoaded) return null;
    if (userCanEditOrder()) return "full";
    if (
      canEditOrder &&
      !userRoles.isVendor &&
      !userRoles.isClient
    ) {
      return "full";
    }
    if (
      (userRoles.isVendor || userRoles.isClient) &&
      user?.id &&
      order &&
      getCustomerEditBlockReason(
        {
          order_type: order.order_type as "catering" | "on_demand",
          userId: (order as any).userId ?? null,
          status: order.status,
          driverStatus: (order as any).driverStatus ?? null,
        },
        user.id,
      ) === null
    ) {
      return "customer";
    }
    return null;
  })();

  // Set granular permissions based on user roles
  const effectivePermissions = {
    canViewOrderTitle:
      canViewOrderTitle || userRoles.isAdmin || userRoles.isSuperAdmin,
    canViewOrderStatus:
      canViewOrderStatus || userRoles.isAdmin || userRoles.isSuperAdmin,
    canViewOrderNumber:
      canViewOrderNumber || userRoles.isAdmin || userRoles.isSuperAdmin,
    canViewDeliveryDate:
      canViewDeliveryDate || userRoles.isAdmin || userRoles.isSuperAdmin,
    canViewDeliveryTime:
      canViewDeliveryTime || userRoles.isAdmin || userRoles.isSuperAdmin,
  };

  // Determine if user can assign drivers based on role
  const canUserAssignDriver = canAssignDriver && !userRoles.isVendor;

  // Timeline click-to-update: use the prop directly since the parent page
  // already sets it based on the route (driver, helpdesk via admin, admin).
  // Route protection middleware ensures only authorized roles reach these pages.
  const canUserUpdateTimeline = canUpdateDriverStatus;

  // Outside the admin area the site header overlays the top of the page. The
  // loaded order clears it with pt-16 + mt-20 (9rem); the loading, not-found
  // and error screens need the same offset or they render under the menu.
  const stateTopPadding = effectivePermissions.canViewOrderTitle
    ? "pt-8"
    : "pt-36";

  if (isLoading) {
    return <OrderSkeleton topPadding={stateTopPadding} />;
  }

  if (!order) {
    return (
      // min-h-[70vh], not min-h-screen: a global Safari rule in index.css turns
      // min-h-screen into -webkit-fill-available, which collapses to the card
      // height here and leaves the footer glued to it.
      <div
        data-testid="order-state-shell"
        className={`flex min-h-[70vh] items-center justify-center bg-gradient-to-br from-slate-50 via-white to-slate-50 pb-16 ${stateTopPadding}`}
      >
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.3 }}
          className="mx-4 max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl"
        >
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-slate-100">
            <AlertCircle className="h-8 w-8 text-slate-400" />
          </div>
          <h2 className="mb-3 text-2xl font-bold text-slate-800">
            {loadError === "failed" ? "Unable to Load Order" : "Order Not Found"}
          </h2>
          <p className="mb-6 text-slate-500">
            {loadError === "failed"
              ? "Something went wrong while loading order:"
              : "We couldn't find order:"}{" "}
            <span className="font-medium text-slate-700">{orderNumber}</span>
          </p>
          <Button
            variant="default"
            onClick={() => window.history.back()}
            className="rounded-xl bg-blue-600 px-6 py-2 text-white shadow-lg transition-all duration-200 hover:bg-blue-700 hover:shadow-xl"
          >
            Go Back
          </Button>
        </motion.div>
      </div>
    );
  }

  const statusInfo = getStatusConfig(order.status as string);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-slate-50">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className={`container mx-auto px-6 pb-8 ${effectivePermissions.canViewOrderTitle ? "pt-8" : "pt-16"}`}
      >
        {/* Mobile logo */}
        <div className="flex justify-center py-4 md:hidden">
          <img
            src={getCloudinaryUrl("logo/new-logo-ready-set")}
            alt="Ready Set logo"
            className="h-auto w-48"
          />
        </div>

        {/* Modern Header */}
        <div className="mb-8">
          {/* Title Section */}
          <div
            className={`mb-6 ${effectivePermissions.canViewOrderTitle ? "mt-8" : "mt-20"}`}
          >
            <div className="flex items-start justify-between">
              <div className="flex-1">
                {/* Order Title and Status - Only visible to admin/super admin */}
                {effectivePermissions.canViewOrderTitle && (
                  <div className="mb-4 flex items-center gap-3">
                    <h1 className="text-3xl font-bold text-slate-800">
                      {order.order_type === "catering"
                        ? "Catering Request"
                        : "On-Demand Order"}
                    </h1>
                    {effectivePermissions.canViewOrderStatus && (
                      <Badge className="border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-700">
                        {order.status.toUpperCase()}
                      </Badge>
                    )}
                  </div>
                )}

                {/* Order Details Row - Only visible to admin/super admin */}
                {(effectivePermissions.canViewOrderNumber ||
                  effectivePermissions.canViewDeliveryDate ||
                  effectivePermissions.canViewDeliveryTime) && (
                  <div className="flex items-center gap-6 text-sm text-slate-600">
                    {effectivePermissions.canViewOrderNumber && (
                      <div className="flex items-center gap-2">
                        <Package className="h-4 w-4 text-slate-500" />
                        <span className="font-medium">{order.orderNumber}</span>
                      </div>
                    )}
                    {effectivePermissions.canViewDeliveryDate &&
                      order.pickupDateTime && (
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-slate-500" />
                          <span>
                            {new Date(order.pickupDateTime).toLocaleDateString(
                              undefined,
                              {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                                timeZone: orderZone,
                              },
                            )}
                          </span>
                        </div>
                      )}
                    {effectivePermissions.canViewDeliveryTime &&
                      order.pickupDateTime && (
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 text-slate-500" />
                          <span>
                            {new Date(order.pickupDateTime).toLocaleTimeString(
                              undefined,
                              {
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: true,
                                timeZone: orderZone,
                              },
                            )}
                          </span>
                          <span className="text-xs font-medium text-slate-400">
                            {timezoneAbbreviation(orderZone)}
                          </span>
                        </div>
                      )}
                  </div>
                )}
              </div>

              {/* Assign Driver Button - Top Right */}
              {canUserAssignDriver && (
                <div className="ml-6">
                  <Button
                    onClick={handleOpenDriverDialog}
                    className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white shadow-sm hover:bg-blue-700"
                  >
                    <Truck className="h-4 w-4" />
                    Assign Driver
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          {/* Left Column - Main Content */}
          <div className="space-y-8 lg:col-span-2">
            {/* Driver & Status Section */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-6">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-800">
                    <Truck className="h-5 w-5 text-blue-600" />
                    Driver & Status
                  </h2>
                  {isActiveOrder && (
                    <RealtimeStatusIndicator
                      isConnected={isStatusConnected || isRealtimeConnected}
                      isConnecting={isStatusConnecting}
                      error={statusError}
                      onReconnect={reconnectStatus}
                      size="sm"
                    />
                  )}
                </div>
              </div>
              <div className="space-y-6 p-6">
                <DriverStatusCard
                  order={{
                    id: order.id,
                    status: order.status,
                    driver_status: order.driverStatus,
                    user_id: order.userId,
                    pickup_time: order.pickupDateTime,
                    arrival_time: order.arrivalDateTime,
                    complete_time: order.completeDateTime,
                    updated_at: order.updatedAt,
                  }}
                  driverInfo={driverInfo}
                  updateDriverStatus={updateDriverStatus}
                  canAssignDriver={canUserAssignDriver}
                  canUpdateDriverStatus={canUpdateDriverStatus}
                  onAssignDriver={handleOpenDriverDialog}
                  showAssignDriverButton={false}
                />
                <Separator />
                <OrderStatusCard
                  order_type={order.order_type}
                  initialStatus={order.status}
                  orderId={order.id}
                  onStatusChange={handleOrderStatusChange}
                  canChangeStatus={userRoles.isAdmin || userRoles.isSuperAdmin}
                />
                <Separator />
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-slate-700">
                    Delivery Timeline
                  </h3>
                  <DeliveryTimeline
                    createdAt={order.createdAt}
                    enRouteToVendorAt={(order as any).deliveryTimestamps?.enRouteToVendorAt}
                    arrivedAtVendorAt={(order as any).deliveryTimestamps?.arrivedAtVendorAt}
                    pickedUpAt={(order as any).deliveryTimestamps?.pickedUpAt}
                    enRouteAt={(order as any).deliveryTimestamps?.enRouteAt}
                    arrivedAtClientAt={(order as any).deliveryTimestamps?.arrivedAtClientAt}
                    deliveredAt={(order as any).deliveryTimestamps?.deliveredAt}
                    estimatedPickupTime={order.pickupDateTime}
                    estimatedDeliveryTime={order.arrivalDateTime ?? order.completeDateTime}
                    timeZone={orderZone}
                    currentStatus={order.driverStatus}
                    canUpdateStatus={canUserUpdateTimeline}
                    onStatusUpdate={updateDriverStatus}
                  />
                  <div className="mt-3">
                    <DeliveryRecipient receivedBy={(order as any).deliveryReceivedBy} />
                  </div>
                </div>
              </div>
            </div>

            {/* Order Details */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-6">
                <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-800">
                  <ClipboardList className="h-5 w-5 text-amber-600" />
                  Order Details
                </h2>
              </div>
              <div className="p-6">
                <OrderDetails order={order} />
              </div>
            </div>

            {/* Addresses */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-6">
                <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-800">
                  <MapPin className="h-5 w-5 text-green-600" />
                  Locations
                </h2>
              </div>
              <div className="p-6">
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  {order.pickupAddress && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
                        <div className="h-2 w-2 rounded-full bg-blue-500"></div>
                        Pickup Location
                      </div>
                      <div className="border-l-2 border-blue-100 pl-4">
                        <AddressInfo address={order.pickupAddress} title="" />
                      </div>
                    </div>
                  )}
                  {order.deliveryAddress && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
                        <div className="h-2 w-2 rounded-full bg-green-500"></div>
                        Delivery Location
                      </div>
                      <div className="border-l-2 border-green-100 pl-4">
                        <AddressInfo address={order.deliveryAddress} title="" />
                      </div>
                    </div>
                  )}
                </div>
                {/* Mini Map for order locations */}
                <div className="mt-6">
                  <OrderLocationMap
                    pickupAddress={order.pickupAddress}
                    deliveryAddress={order.deliveryAddress}
                    driverLocation={driverLocation}
                    height="250px"
                    className="rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>

            {/* Additional Information */}
            {(order.clientAttention ||
              order.pickupNotes ||
              order.specialNotes) && (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 p-6">
                  <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-800">
                    <FileText className="h-5 w-5 text-purple-600" />
                    Additional Information
                  </h2>
                </div>
                <div className="p-6">
                  <AdditionalInfo
                    clientAttention={order.clientAttention}
                    pickupNotes={order.pickupNotes}
                    specialNotes={order.specialNotes}
                  />
                </div>
              </div>
            )}

            {/* Partner order details (CaterCow contract v0.5) */}
            {order.order_type === "catering" &&
              hasPartnerOrderDetails({
                driverCheckInCode: order.driverCheckInCode,
                driverCheckInPhone: order.driverCheckInPhone,
                partnerItems: order.partnerItems,
                manifestUrl: order.manifestUrl,
              }) && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 p-6">
                    <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-800">
                      <ClipboardList className="h-5 w-5 text-purple-600" />
                      Partner Order Details
                    </h2>
                  </div>
                  <div className="p-6">
                    <PartnerOrderDetails
                      driverCheckInCode={order.driverCheckInCode}
                      driverCheckInPhone={order.driverCheckInPhone}
                      partnerItems={order.partnerItems}
                      manifestUrl={order.manifestUrl}
                      storedManifestUrl={currentManifestFileUrl(files)}
                    />
                  </div>
                </div>
              )}

            {/* Proof of Delivery (all POD photos, up to 3) */}
            <ProofOfDeliveryPanel
              orderId={order.id.toString()}
              orderNumber={order.orderNumber}
              files={files}
            />

            {/* Order Files */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-6">
                <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-800">
                  <FileText className="h-5 w-5 text-indigo-600" />
                  Order Files
                </h2>
              </div>
              <div className="p-6">
                <OrderFilesManager
                  orderNumber={order.orderNumber}
                  order_type={order.order_type}
                  orderId={order.id.toString()}
                  initialFiles={files}
                />
              </div>
            </div>
          </div>

          {/* Right Column - Sidebar */}
          <div className="space-y-6">
            {/* Customer Information */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-6">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-800">
                  <User className="h-5 w-5 text-blue-600" />
                  Customer
                </h2>
              </div>
              <div className="p-6">
                <div className="space-y-4">
                  {order.user?.name && (
                    <div>
                      <div className="mb-1 text-sm font-medium text-slate-500">
                        Name
                      </div>
                      <div className="font-medium text-slate-800">
                        {order.user.name}
                      </div>
                    </div>
                  )}
                  {order.user?.email && (
                    <div>
                      <div className="mb-1 text-sm font-medium text-slate-500">
                        Email
                      </div>
                      <div className="flex items-center gap-2 text-slate-800">
                        <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                        <a
                          href={`mailto:${order.user.email}`}
                          className="min-w-0 break-all transition-colors hover:text-blue-600"
                        >
                          {order.user.email}
                        </a>
                      </div>
                    </div>
                  )}
                  {order.user?.contactNumber && (
                    <div>
                      <div className="mb-1 text-sm font-medium text-slate-500">
                        Phone
                      </div>
                      <div className="flex items-center gap-2 text-slate-800">
                        <Phone className="h-4 w-4 text-slate-400" />
                        <a
                          href={`tel:${order.user.contactNumber}`}
                          className="transition-colors hover:text-blue-600"
                        >
                          {order.user.contactNumber}
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-6">
                <h2 className="text-lg font-semibold text-slate-800">
                  Quick Actions
                </h2>
              </div>
              <div className="space-y-3 p-6">
                {/* Edit Order Button — full dialog for admin/helpdesk, customer dialog for vendor/client owner */}
                {editMode === "full" &&
                  !TERMINAL_STATUSES.includes(order.status.toUpperCase() as typeof TERMINAL_STATUSES[number]) && (
                  <Button
                    variant="outline"
                    className="w-full justify-start gap-2 border-primary/20 bg-primary/5 hover:bg-primary/10"
                    onClick={() => setIsEditDialogOpen(true)}
                  >
                    <Pencil className="h-4 w-4 text-primary" />
                    Edit Order
                  </Button>
                )}
                {editMode === "customer" && (
                  <Button
                    variant="outline"
                    className="w-full justify-start gap-2 border-primary/20 bg-primary/5 hover:bg-primary/10"
                    onClick={() => setIsCustomerEditDialogOpen(true)}
                  >
                    <Pencil className="h-4 w-4 text-primary" />
                    Edit Order
                  </Button>
                )}
                <Button
                  variant="outline"
                  className="w-full justify-start gap-2 hover:bg-slate-50"
                  onClick={() => window.print()}
                >
                  <FileText className="h-4 w-4" />
                  Print Order
                </Button>
                {order.user?.email && (
                  <Button
                    variant="outline"
                    className="w-full justify-start gap-2 hover:bg-slate-50"
                    onClick={() =>
                      window.open(
                        `mailto:${order.user?.email}?subject=Regarding Order ${order.orderNumber}`,
                      )
                    }
                  >
                    <Mail className="h-4 w-4" />
                    Email Customer
                  </Button>
                )}
                {order.user?.contactNumber && (
                  <Button
                    variant="outline"
                    className="w-full justify-start gap-2 hover:bg-slate-50"
                    onClick={() =>
                      window.open(`tel:${order.user?.contactNumber}`)
                    }
                  >
                    <Phone className="h-4 w-4" />
                    Call Customer
                  </Button>
                )}
              </div>
            </div>

            {/* Timeline intentionally rendered once, in the main column above
                (see "Delivery Timeline"). A second sidebar copy duplicated the
                pickup/delivery times on desktop. */}
          </div>
        </div>
      </motion.div>

      <DriverAssignmentDialog
        isOpen={isDriverDialogOpen}
        onOpenChange={(open) => {
          setIsDriverDialogOpen(open);
        }}
        isDriverAssigned={isDriverAssigned}
        drivers={drivers}
        selectedDriver={selectedDriver}
        onDriverSelection={handleDriverSelection}
        onAssignOrEditDriver={handleAssignOrEditDriver}
      />

      {/* Edit Order Dialog — admin/helpdesk full dialog */}
      {editMode === "full" && (
        <EditOrderDialog
          isOpen={isEditDialogOpen}
          onOpenChange={setIsEditDialogOpen}
          order={order}
          onSaveSuccess={fetchOrderDetails}
        />
      )}

      {/* Customer Edit Order Dialog — vendor/client two-field dialog */}
      {editMode === "customer" && (
        <CustomerEditOrderDialog
          isOpen={isCustomerEditDialogOpen}
          onOpenChange={setIsCustomerEditDialogOpen}
          order={order}
          onSaveSuccess={fetchOrderDetails}
        />
      )}
    </div>
  );
};

export default SingleOrder;

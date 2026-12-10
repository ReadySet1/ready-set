// src/app/api/orders/[orderNumber]/files/route.ts

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth-middleware';
import { STORAGE_BUCKETS } from '@/utils/file-service';
import { POD_BUCKET_NAME } from '@/utils/supabase/storage';
import { mergeSignedUrlMaps, splitFilePathsByBucket } from '@/utils/file-bucket-split';
import { DEFAULT_SIGNED_URL_EXPIRATION } from '@/config/file-config';
import { prisma } from '@/utils/prismaDB';
import { canReadOrder } from '@/lib/orders/order-read-access';
import { PARTNER_MANIFEST_CATEGORY } from '@/types/partner-order';
import { isCopyOfLink } from '@/lib/services/partner-manifest';


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ order_number: string }> }
) {
  // Add debug logging to see what parameters we're receiving
    
  // Await params before accessing its properties and decode the order number
  const { order_number: encodedOrderNumber } = await params;
  const order_number = decodeURIComponent(encodedOrderNumber);
  
  // Check if order_number exists
  if (!order_number) {
        return NextResponse.json(
      { error: "Missing order number parameter" },
      { status: 400 }
    );
  }
  
  const orderNumber = order_number;
    
  try {
    // Bearer-first with cookie fallback (the repo convention for API routes).
    // The native wrapper apps call this route with only an Authorization
    // header and no Supabase cookie; a cookie-only check 401'd them and the
    // driver's proof-of-delivery card silently stayed hidden. Every role may
    // authenticate here — which orders a caller may read is decided below.
    const auth = await withAuth(request);
    if (!auth.success) {
      return auth.response!;
    }
    const { user } = auth.context;

    const orderSelect = {
      id: true,
      userId: true,
      dispatches: { select: { driverId: true } },
    } as const;

    // Try to fetch the catering request
    const cateringRequest = await prisma.cateringRequest.findFirst({
      where: {
        orderNumber: {
          equals: orderNumber,
          mode: 'insensitive'
        },
        deletedAt: null,
      },
      select: { ...orderSelect, manifestUrl: true },
    });

    // Try to fetch the on-demand request if catering request not found
    const order =
      cateringRequest ??
      (await prisma.onDemand.findFirst({
        where: {
          orderNumber: {
            equals: orderNumber,
            mode: 'insensitive'
          },
          deletedAt: null,
        },
        select: orderSelect,
      }));

    // Staff, owner or assigned driver only. Others get the same 404 as a
    // missing order so order numbers can't be probed.
    if (
      !order ||
      !canReadOrder({
        callerId: user.id,
        callerType: user.type,
        orderUserId: order.userId,
        assignedDriverIds: order.dispatches.map((d) => d.driverId),
      })
    ) {
      return NextResponse.json(
        { error: "Order not found" },
        { status: 404 }
      );
    }
    const orderId = order.id;

    // Fetch files for the order
    const files = await prisma.fileUpload.findMany({
      where: {
        OR: [
          { cateringRequestId: orderId },
          { onDemandId: orderId },
          {
            OR: [
              {
                category: "catering-order",
                cateringRequestId: orderId
              },
              {
                category: "on-demand",
                onDemandId: orderId
              }
            ]
          }
        ]
      },
      orderBy: {
        uploadedAt: 'desc'
      },
      take: 100,
    });

    // Generate fresh signed URLs using batch cache for better performance
    // This solves the N+1 query problem and provides caching for repeated requests
    const { getSignedUrlCache } = await import('@/lib/signed-url-cache');
    const cache = getSignedUrlCache();

    // POD photos and pickup signatures live in the dedicated
    // 'delivery-proofs' bucket; everything else lives in the default
    // 'fileUploader' bucket. Split per bucket, sign each non-empty group
    // against its own bucket, then merge so the path -> URL lookup (and the
    // response shape) is unchanged.
    const { podPaths, defaultPaths } = splitFilePathsByBucket(files);

    const emptyMap = new Map<string, string>();
    const [defaultUrls, podUrls] = await Promise.all([
      defaultPaths.length > 0
        ? cache.getBatchSignedUrls(
            STORAGE_BUCKETS.DEFAULT,
            defaultPaths,
            DEFAULT_SIGNED_URL_EXPIRATION
          )
        : Promise.resolve(emptyMap),
      podPaths.length > 0
        ? cache.getBatchSignedUrls(
            POD_BUCKET_NAME,
            podPaths,
            DEFAULT_SIGNED_URL_EXPIRATION
          )
        : Promise.resolve(emptyMap),
    ]);
    const signedUrlMap = mergeSignedUrlMaps(defaultUrls, podUrls);

    // Partner manifest copies say whether they hold the order's current link.
    // After a failed replace the copy of the old link is still stored, and
    // only the current one may be shown as the order's manifest.
    const manifestUrl = cateringRequest?.manifestUrl ?? null;
    const markManifest = <T extends { category: string | null; filePath: string | null }>(file: T) =>
      file.category === PARTNER_MANIFEST_CATEGORY
        ? { ...file, isCurrentManifest: isCopyOfLink(file.filePath, manifestUrl) }
        : file;

    // Map signed URLs back to files
    const filesWithSignedUrls = files.map(file => {
      if (file.filePath && signedUrlMap.has(file.filePath)) {
        return markManifest({
          ...file,
          fileUrl: signedUrlMap.get(file.filePath)
        });
      }
      // Return original file if no filePath or signed URL generation failed
      return markManifest(file);
    });

    return NextResponse.json(filesWithSignedUrls);

  } catch (error) {
    console.error("Error processing files request:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
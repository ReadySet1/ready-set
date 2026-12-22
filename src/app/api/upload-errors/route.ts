// src/app/api/upload-errors/route.ts
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/utils/prismaDB";
import { withAuth } from "@/lib/auth-middleware";
import { recordUploadError, UPLOAD_ERROR_LIMITS } from "@/lib/upload-error-recorder";

const STAFF_ROLES = ["ADMIN", "SUPER_ADMIN", "HELPDESK"];
const MAX_PAGE_SIZE = 100;

const detailsSchema = z.unknown().refine(
  (value) => {
    if (value === undefined || value === null) return true;
    try {
      return (JSON.stringify(value) ?? "").length <= UPLOAD_ERROR_LIMITS.details;
    } catch {
      return false;
    }
  },
  { message: "details is too large" },
);

const reportSchema = z.object({
  correlationId: z.string().min(1).max(UPLOAD_ERROR_LIMITS.correlationId),
  errorType: z.string().min(1).max(UPLOAD_ERROR_LIMITS.errorType),
  message: z.string().min(1).max(UPLOAD_ERROR_LIMITS.message),
  userMessage: z.string().max(UPLOAD_ERROR_LIMITS.userMessage).optional(),
  details: detailsSchema.optional(),
  userId: z.string().uuid().optional(),
  timestamp: z.iso.datetime({ offset: true }).optional(),
  retryable: z.boolean().optional(),
});

function pageParam(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

// Middleware does not run for /api/*. Reports come from signed-in callers;
// server routes record errors in-process through reportUploadError().
export async function POST(request: NextRequest) {
  const auth = await withAuth(request, { requireAuth: true });
  if (!auth.success || !auth.context.user) {
    return auth.response ?? NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const caller = auth.context.user;
  const callerIsStaff = STAFF_ROLES.includes(caller.type?.toUpperCase());

  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = reportSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json(
        {
          error: "Invalid error report",
          field: issue?.path.join(".") || undefined,
        },
        { status: 400 }
      );
    }
    const report = parsed.data;

    // A report is filed under the caller; staff may file one for another user.
    const errorRecord = await recordUploadError({
      correlationId: report.correlationId,
      errorType: report.errorType,
      message: report.message,
      userMessage: report.userMessage,
      details: report.details,
      userId: callerIsStaff ? report.userId ?? caller.id : caller.id,
      timestamp: report.timestamp ? new Date(report.timestamp) : undefined,
      retryable: report.retryable,
    });

    return NextResponse.json({
      success: true,
      errorId: errorRecord.id,
      correlationId: report.correlationId
    });
  } catch (error) {
    console.error("Error reporting upload error:", error);
    return NextResponse.json(
      { error: "Failed to report error" },
      { status: 500 }
    );
  }
}

// The error log is for staff, at most MAX_PAGE_SIZE rows per request.
export async function GET(request: NextRequest) {
  const auth = await withAuth(request, { allowedRoles: STAFF_ROLES, requireAuth: true });
  if (!auth.success || auth.response) {
    return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const correlationId = searchParams.get("correlationId");
    const limit = pageParam(searchParams.get("limit"), MAX_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = pageParam(searchParams.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER);

    if (correlationId) {
      // Get specific error by correlation ID
      const errorRecord = await prisma.uploadError.findUnique({
        where: { correlationId }
      });

      if (!errorRecord) {
        return NextResponse.json(
          { error: "Error not found" },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        error: {
          id: errorRecord.id,
          correlationId: errorRecord.correlationId,
          errorType: errorRecord.errorType,
          message: errorRecord.message,
          userMessage: errorRecord.userMessage,
          details: errorRecord.details ? JSON.parse(errorRecord.details) : null,
          userId: errorRecord.userId,
          timestamp: errorRecord.timestamp,
          retryable: errorRecord.retryable,
          resolved: errorRecord.resolved
        }
      });
    } else {
      // Get list of errors with pagination
      const errors = await prisma.uploadError.findMany({
        orderBy: { timestamp: "desc" },
        take: limit,
        skip: offset
      });

      const totalCount = await prisma.uploadError.count();

      return NextResponse.json({
        success: true,
        errors: errors.map(error => ({
          id: error.id,
          correlationId: error.correlationId,
          errorType: error.errorType,
          message: error.message,
          userMessage: error.userMessage,
          userId: error.userId,
          timestamp: error.timestamp,
          retryable: error.retryable,
          resolved: error.resolved
        })),
        pagination: {
          total: totalCount,
          limit,
          offset,
          hasMore: offset + limit < totalCount
        }
      });
    }
  } catch (error) {
    console.error("Error fetching upload errors:", error);
    return NextResponse.json(
      { error: "Failed to fetch errors" },
      { status: 500 }
    );
  }
}

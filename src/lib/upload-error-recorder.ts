// src/lib/upload-error-recorder.ts
//
// Server-only: stores upload error reports. Server routes call
// reportUploadError() directly instead of posting to /api/upload-errors, so
// recording an error needs no HTTP request and no credentials.
import { prisma } from "@/utils/prismaDB";
import type { UploadError } from "@/types/upload";

/** Maximum stored length of each text field. */
export const UPLOAD_ERROR_LIMITS = {
  correlationId: 100,
  errorType: 100,
  message: 2000,
  userMessage: 2000,
  details: 10000,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface UploadErrorRecordInput {
  correlationId: string;
  errorType: string;
  message: string;
  userMessage?: string;
  details?: unknown;
  userId?: string | null;
  timestamp?: Date;
  retryable?: boolean;
}

function serializeDetails(details: unknown): string | null {
  if (details === undefined || details === null) return null;
  let serialized: string;
  try {
    serialized = JSON.stringify(details) ?? "";
  } catch {
    return null;
  }
  if (!serialized) return null;
  return serialized.length <= UPLOAD_ERROR_LIMITS.details
    ? serialized
    : JSON.stringify({ truncated: true });
}

/** Stores one upload error report. Text fields are capped to UPLOAD_ERROR_LIMITS. */
export async function recordUploadError(
  input: UploadErrorRecordInput,
): Promise<{ id: string }> {
  const record = await prisma.uploadError.create({
    data: {
      correlationId: input.correlationId.slice(0, UPLOAD_ERROR_LIMITS.correlationId),
      errorType: input.errorType.slice(0, UPLOAD_ERROR_LIMITS.errorType),
      message: input.message.slice(0, UPLOAD_ERROR_LIMITS.message),
      userMessage: (input.userMessage ?? "").slice(0, UPLOAD_ERROR_LIMITS.userMessage),
      details: serializeDetails(input.details),
      userId: input.userId && UUID_RE.test(input.userId) ? input.userId : null,
      timestamp: input.timestamp ?? new Date(),
      retryable: input.retryable ?? false,
      resolved: false,
    },
  });
  return { id: record.id };
}

/**
 * Records an upload error from server code without blocking the response:
 * returns immediately and never throws. Errors that carry no correlation id
 * are not recorded.
 */
export function reportUploadError(error: UploadError, userId?: string): void {
  const correlationId = error.correlationId;
  if (!correlationId) return;

  void recordUploadError({
    correlationId,
    errorType: error.type,
    message: error.message,
    userMessage: error.userMessage,
    details: error.details,
    userId,
    timestamp: error.timestamp,
    retryable: error.retryable,
  }).catch((recordError: unknown) => {
    console.error("[ERROR_REPORTING] Failed to record upload error:", {
      correlationId,
      errorType: error.type,
      reason: recordError instanceof Error ? recordError.message : "unknown",
    });
  });
}

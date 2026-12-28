import { prisma } from "@/utils/prismaDB";
import { STORAGE_BUCKETS } from "@/utils/file-service";
import { userIsDispatchedDriverForOrder } from "@/lib/auth/driver-ownership";

/**
 * Rules for where POST /api/file-uploads may write a file and what the
 * record may be linked to. The route derives the path itself; nothing here
 * trusts the form beyond plain identifiers.
 */

/** Buckets an upload may be written to. */
const ALLOWED_BUCKETS: ReadonlySet<string> = new Set(Object.values(STORAGE_BUCKETS));

/** Entity type and id end up in the storage path, so both are plain identifiers. */
const ENTITY_TYPE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ENTITY_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Entity types and categories that make the route treat the upload as an order file. */
const ORDER_ENTITY_TYPES = new Set([
  "catering",
  "catering_request",
  "catering_order",
  "catering-order",
  "on_demand",
  "on-demand",
  "ondemand",
]);
const ORDER_CATEGORIES = new Set(["catering-order", "catering", "on-demand"]);

/**
 * The bucket to write to: the default one when none is requested, the
 * requested one when it is on the allowlist, otherwise null (not allowed).
 */
export function resolveUploadBucket(requested: string | null | undefined): string | null {
  if (!requested) return STORAGE_BUCKETS.DEFAULT;
  return ALLOWED_BUCKETS.has(requested) ? requested : null;
}

export function isValidEntityType(entityType: string): boolean {
  return ENTITY_TYPE_RE.test(entityType);
}

/** An empty id is valid: the route then generates a temporary one. */
export function isValidEntityId(entityId: string | null | undefined): boolean {
  return !entityId || ENTITY_ID_RE.test(entityId);
}

/** Ids of entities that do not exist yet (`temp-…` / `temp_…`), or no id at all. */
export function isTemporaryEntityId(entityId: string | null | undefined): boolean {
  return !entityId || entityId.startsWith("temp-") || entityId.startsWith("temp_");
}

/**
 * An order belongs to the user who placed it and to the driver it is
 * dispatched to. Looks in both order tables.
 */
async function callerMayAttachToOrder(orderId: string, callerId: string): Promise<boolean> {
  if (!UUID_RE.test(orderId)) return false;

  const [catering, onDemand] = await Promise.all([
    prisma.cateringRequest.findFirst({
      where: { id: orderId, userId: callerId, deletedAt: null },
      select: { id: true },
    }),
    prisma.onDemand.findFirst({
      where: { id: orderId, userId: callerId, deletedAt: null },
      select: { id: true },
    }),
  ]);
  if (catering || onDemand) return true;

  return userIsDispatchedDriverForOrder(callerId, orderId);
}

/**
 * Non-staff callers attach files only to what is theirs: their own profile,
 * or an order that belongs to them. Uploads for an entity that does not exist
 * yet (temporary id) are linked to nothing and are always allowed.
 *
 * `entityType` and `category` are the values the route will act on — both can
 * make it link the record to an order, so both are considered.
 */
export async function callerMayAttachTo({
  entityType,
  category,
  entityId,
  callerId,
}: {
  entityType: string;
  category: string;
  entityId: string | null | undefined;
  callerId: string;
}): Promise<boolean> {
  if (!entityId || isTemporaryEntityId(entityId)) return true;

  const normalizedType = entityType.toLowerCase();
  const targetsUser = normalizedType === "user";
  const targetsOrder =
    ORDER_ENTITY_TYPES.has(normalizedType) || ORDER_CATEGORIES.has(category.toLowerCase());

  if (!targetsUser && !targetsOrder) return false;
  if (targetsUser && entityId !== callerId) return false;
  if (targetsOrder && !(await callerMayAttachToOrder(entityId, callerId))) return false;
  return true;
}

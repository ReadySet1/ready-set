/**
 * Who may read an order (detail, proof-of-delivery, files, and the PATCH read
 * gate): staff, the order's owner, or a driver assigned to it through a
 * dispatch. Pure — callers load the data.
 */
const STAFF_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'HELPDESK']);

export interface OrderReadAccessInput {
  callerId: string;
  callerType: string | null | undefined;
  orderUserId: string | null | undefined;
  assignedDriverIds: ReadonlyArray<string | null | undefined>;
}

export function canReadOrder({
  callerId,
  callerType,
  orderUserId,
  assignedDriverIds,
}: OrderReadAccessInput): boolean {
  if (callerType && STAFF_ROLES.has(callerType.toUpperCase())) return true;
  if (orderUserId && orderUserId === callerId) return true;
  return assignedDriverIds.includes(callerId);
}

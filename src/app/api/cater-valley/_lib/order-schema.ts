/**
 * Partner Order API — request schema shared by /orders/draft and
 * /orders/update, plus the helpers that map the optional order fields
 * (contract v0.5) onto the order row.
 *
 * Every field added in v0.5 is optional, so a request without them keeps
 * the exact behavior it had before.
 */

import { z } from 'zod';
import { calculatePickupTime } from '@/lib/services/pricingService';
import { localTimeToUtc } from '@/lib/utils/timezone';
import type { PartnerOrderItem } from '@/types/partner-order';

/** 24-hour "HH:MM" with real hour/minute ranges. */
const TIME_24H = /^([01]\d|2[0-3]):[0-5]\d$/;

const MAX_PARTNER_ITEMS = 200;

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Digits of a phone number; a leading + is dropped too, it is not a digit. */
function phoneDigits(phone: string): string {
  return phone.trim().replace(/^\+/, '').replace(/\D/g, '');
}

const PartnerOrderItemSchema = z.object({
  quantity: z.number().int().positive('Item quantity must be a positive whole number'),
  name: z.string().trim().min(1, 'Item name is required').max(200),
});

const orderFields = {
  orderCode: z.string().min(1, 'Order code is required'),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format (YYYY-MM-DD)'),
  deliveryTime: z.string().regex(/^\d{2}:\d{2}$/, 'Invalid time format (HH:MM)'),
  /** Agreed pickup time, "HH:MM" 24h Pacific Time, same day as deliveryDate. */
  pickupTime: z.string().regex(TIME_24H, 'Invalid pickupTime (HH:MM, 24-hour)').optional(),
  totalItem: z.number().int().min(1, 'At least 1 item required'),
  priceTotal: z.number().min(0, 'Price must be non-negative'),
  pickupLocation: z.object({
    name: z.string().min(1, 'Pickup location name is required'),
    address: z.string().min(1, 'Pickup address is required'),
    city: z.string().min(1, 'Pickup city is required'),
    state: z.string().min(2, 'Pickup state is required'),
    zip: z.string().optional(),
    phone: z.string().optional(),
    instructions: z.string().max(500).optional(),
  }),
  dropOffLocation: z.object({
    name: z.string().min(1, 'Drop-off location name is required'),
    address: z.string().min(1, 'Drop-off address is required'),
    city: z.string().min(1, 'Drop-off city is required'),
    state: z.string().min(2, 'Drop-off state is required'),
    zip: z.string().optional(),
    /** Unit, suite or floor. */
    unit: z.string().max(50).optional(),
    instructions: z.string().optional(),
    recipient: z.object({
      name: z.string().min(1, 'Recipient name is required'),
      phone: z.string().min(10, 'Valid phone number is required'),
    }),
  }),
  driverCheckIn: z
    .object({
      code: z.string().trim().min(1, 'Check-in code is required').max(50),
      phone: z
        .string()
        .trim()
        .max(30)
        .refine((phone) => phoneDigits(phone).length >= 7, 'Check-in phone must contain at least 7 digits'),
    })
    .optional(),
  items: z.array(PartnerOrderItemSchema).max(MAX_PARTNER_ITEMS).optional(),
  manifestUrl: z
    .string()
    .trim()
    .max(2048)
    .refine(isHttpsUrl, 'manifestUrl must be an https URL')
    .optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
};

/**
 * Partners (registry slug) whose contract includes the v0.5 optional order
 * fields. Every other partner keeps its pre-v0.5 behavior: the fields are
 * dropped before validation, exactly as the old schema ignored unknown keys.
 */
const PARTNERS_WITH_ORDER_FIELDS: ReadonlySet<string> = new Set(['catercow']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Drop the v0.5 order fields from a request body of a partner that does not use them. */
export function stripUnsupportedOrderFields(body: unknown, partnerSlug: string): unknown {
  if (PARTNERS_WITH_ORDER_FIELDS.has(partnerSlug) || !isRecord(body)) return body;

  const stripped: Record<string, unknown> = { ...body };
  for (const key of ['pickupTime', 'driverCheckIn', 'items', 'manifestUrl']) delete stripped[key];
  if (isRecord(body.pickupLocation)) {
    const pickupLocation = { ...body.pickupLocation };
    delete pickupLocation.instructions;
    stripped.pickupLocation = pickupLocation;
  }
  if (isRecord(body.dropOffLocation)) {
    const dropOffLocation = { ...body.dropOffLocation };
    delete dropOffLocation.unit;
    stripped.dropOffLocation = dropOffLocation;
  }
  return stripped;
}

export const DraftOrderSchema = z.object(orderFields);

export const UpdateOrderSchema = z.object({
  id: z.string().uuid('Invalid order ID format'),
  ...orderFields,
});

type PickupTimeResult =
  | { ok: true; pickupTime: string }
  | { ok: false; message: string };

/**
 * Pickup instant (UTC ISO) for an order. With `pickupTime` it is the agreed
 * pickup on the delivery day in Pacific Time and must be earlier than the
 * delivery; without it, the default of delivery − 45 min applies.
 */
export function resolvePickupTime(
  deliveryDate: string,
  deliveryTime: string,
  pickupTime?: string,
): PickupTimeResult {
  if (!pickupTime) {
    return { ok: true, pickupTime: calculatePickupTime(deliveryDate, deliveryTime) };
  }

  const pickupUtc = localTimeToUtc(deliveryDate, pickupTime);
  const deliveryUtc = localTimeToUtc(deliveryDate, deliveryTime);
  if (new Date(pickupUtc).getTime() >= new Date(deliveryUtc).getTime()) {
    return {
      ok: false,
      message: `pickupTime (${pickupTime}) must be earlier than deliveryTime (${deliveryTime})`,
    };
  }
  return { ok: true, pickupTime: pickupUtc };
}

/** The order's pickup note, with the partner's pickup instructions on a second line. */
export function buildPickupNotes(
  partnerDisplayName: string,
  pickupLocation: { name: string; instructions?: string },
): string {
  const header = `${partnerDisplayName} Order - Pickup from: ${pickupLocation.name}`;
  const instructions = pickupLocation.instructions?.trim();
  return instructions ? `${header}\n${instructions}` : header;
}

interface PartnerOrderDetails {
  driverCheckInCode: string | null;
  driverCheckInPhone: string | null;
  partnerItems: PartnerOrderItem[] | null;
}

/** Column values for the check-in and manifest items; null when not sent. */
export function partnerOrderDetails(data: {
  driverCheckIn?: { code: string; phone: string };
  items?: PartnerOrderItem[];
}): PartnerOrderDetails {
  const items = data.items?.map((item) => ({ quantity: item.quantity, name: item.name.trim() }));
  return {
    driverCheckInCode: data.driverCheckIn?.code.trim() || null,
    driverCheckInPhone: data.driverCheckIn?.phone.trim() || null,
    partnerItems: items && items.length > 0 ? items : null,
  };
}

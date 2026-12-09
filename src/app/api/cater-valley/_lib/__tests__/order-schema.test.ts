import {
  DraftOrderSchema,
  UpdateOrderSchema,
  resolvePickupTime,
  buildPickupNotes,
  partnerOrderDetails,
} from '../order-schema';

const baseOrder = {
  orderCode: '362704',
  deliveryDate: '2026-12-10',
  deliveryTime: '11:30',
  totalItem: 25,
  priceTotal: 480,
  pickupLocation: {
    name: 'Tacolicious',
    address: '1 Ferry Building',
    city: 'San Francisco',
    state: 'CA',
  },
  dropOffLocation: {
    name: 'Acme HQ',
    address: '500 Howard St',
    city: 'San Francisco',
    state: 'CA',
    recipient: { name: 'Jane Doe', phone: '4155550100' },
  },
};

const newFields = {
  pickupTime: '10:45',
  pickupLocation: { ...baseOrder.pickupLocation, instructions: "Right next to Peet's Coffee" },
  dropOffLocation: { ...baseOrder.dropOffLocation, unit: 'Floor 3' },
  driverCheckIn: { code: 'CC-4821', phone: '4155550199' },
  items: [
    { quantity: 2, name: 'Carnitas tray' },
    { quantity: 1, name: 'Chips & salsa' },
  ],
  manifestUrl: 'https://files.catercow.com/manifests/362704.pdf',
};

describe('DraftOrderSchema', () => {
  it('still accepts a request without any of the new fields', () => {
    expect(DraftOrderSchema.safeParse(baseOrder).success).toBe(true);
  });

  it('accepts all six new optional fields', () => {
    const result = DraftOrderSchema.safeParse({ ...baseOrder, ...newFields });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.items).toHaveLength(2);
      expect(result.data.driverCheckIn).toEqual({ code: 'CC-4821', phone: '4155550199' });
    }
  });

  it.each(['24:00', '9:30', '10:60', '1045'])('rejects pickupTime %s', (pickupTime) => {
    expect(DraftOrderSchema.safeParse({ ...baseOrder, pickupTime }).success).toBe(false);
  });

  it('rejects a non-https manifestUrl', () => {
    const result = DraftOrderSchema.safeParse({
      ...baseOrder,
      manifestUrl: 'http://files.catercow.com/manifests/362704.pdf',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a malformed manifestUrl', () => {
    expect(DraftOrderSchema.safeParse({ ...baseOrder, manifestUrl: 'not a url' }).success).toBe(false);
  });

  it.each([
    [{ quantity: 0, name: 'Tray' }],
    [{ quantity: 1.5, name: 'Tray' }],
    [{ quantity: 1, name: '' }],
  ])('rejects an invalid item line %j', (line) => {
    expect(DraftOrderSchema.safeParse({ ...baseOrder, items: [line] }).success).toBe(false);
  });

  it('rejects more than 200 item lines', () => {
    const items = Array.from({ length: 201 }, (_, i) => ({ quantity: 1, name: `Item ${i}` }));
    expect(DraftOrderSchema.safeParse({ ...baseOrder, items }).success).toBe(false);
  });

  it('requires both code and phone once driverCheckIn is sent', () => {
    expect(
      DraftOrderSchema.safeParse({ ...baseOrder, driverCheckIn: { code: 'CC-4821' } }).success,
    ).toBe(false);
  });

  it.each(['abcdefg', '+1 (555)', '12-34-56'])('rejects a check-in phone without 7 digits: %s', (phone) => {
    expect(
      DraftOrderSchema.safeParse({ ...baseOrder, driverCheckIn: { code: 'CC-4821', phone } }).success,
    ).toBe(false);
  });

  it.each(['415-555-0199', '+1 (415) 555-0199', '5550199'])('accepts the check-in phone %s', (phone) => {
    expect(
      DraftOrderSchema.safeParse({ ...baseOrder, driverCheckIn: { code: 'CC-4821', phone } }).success,
    ).toBe(true);
  });

  it('rejects pickup instructions over 500 characters and a unit over 50', () => {
    expect(
      DraftOrderSchema.safeParse({
        ...baseOrder,
        pickupLocation: { ...baseOrder.pickupLocation, instructions: 'x'.repeat(501) },
      }).success,
    ).toBe(false);
    expect(
      DraftOrderSchema.safeParse({
        ...baseOrder,
        dropOffLocation: { ...baseOrder.dropOffLocation, unit: 'x'.repeat(51) },
      }).success,
    ).toBe(false);
  });
});

describe('UpdateOrderSchema', () => {
  it('requires the order id and accepts the new fields', () => {
    expect(UpdateOrderSchema.safeParse({ ...baseOrder, ...newFields }).success).toBe(false);
    expect(
      UpdateOrderSchema.safeParse({
        id: '123e4567-e89b-12d3-a456-426614174000',
        ...baseOrder,
        ...newFields,
      }).success,
    ).toBe(true);
  });
});

describe('resolvePickupTime', () => {
  it('defaults to 45 minutes before delivery when no pickupTime is sent', () => {
    // 11:30 PT on 2026-12-10 (PST, UTC-8) = 19:30Z; minus 45 min = 18:45Z
    expect(resolvePickupTime('2026-12-10', '11:30')).toEqual({
      ok: true,
      pickupTime: '2026-12-10T18:45:00.000Z',
    });
  });

  it('uses the agreed pickup time, read as Pacific Time on the delivery day', () => {
    expect(resolvePickupTime('2026-12-10', '11:30', '10:15')).toEqual({
      ok: true,
      pickupTime: '2026-12-10T18:15:00.000Z',
    });
  });

  it('honours daylight saving time', () => {
    // 2026-07-01 is PDT (UTC-7): 09:00 PT = 16:00Z
    expect(resolvePickupTime('2026-07-01', '11:00', '09:00')).toEqual({
      ok: true,
      pickupTime: '2026-07-01T16:00:00.000Z',
    });
  });

  it.each(['11:30', '12:00'])('rejects a pickup time of %s for an 11:30 delivery', (pickupTime) => {
    const result = resolvePickupTime('2026-12-10', '11:30', pickupTime);
    expect(result.ok).toBe(false);
  });
});

describe('buildPickupNotes', () => {
  it('keeps the current note when there are no instructions', () => {
    expect(buildPickupNotes('CaterCow', baseOrder.pickupLocation)).toBe(
      'CaterCow Order - Pickup from: Tacolicious',
    );
  });

  it('appends the pickup instructions on their own line', () => {
    expect(
      buildPickupNotes('CaterCow', {
        ...baseOrder.pickupLocation,
        instructions: "  Right next to Peet's Coffee ",
      }),
    ).toBe("CaterCow Order - Pickup from: Tacolicious\nRight next to Peet's Coffee");
  });
});

describe('partnerOrderDetails', () => {
  it('maps the check-in and items, trimming text', () => {
    expect(
      partnerOrderDetails({
        driverCheckIn: { code: ' CC-4821 ', phone: ' 4155550199 ' },
        items: [{ quantity: 2, name: ' Carnitas tray ' }],
      }),
    ).toEqual({
      driverCheckInCode: 'CC-4821',
      driverCheckInPhone: '4155550199',
      partnerItems: [{ quantity: 2, name: 'Carnitas tray' }],
    });
  });

  it('returns nulls when the fields are absent', () => {
    expect(partnerOrderDetails({})).toEqual({
      driverCheckInCode: null,
      driverCheckInPhone: null,
      partnerItems: null,
    });
  });
});

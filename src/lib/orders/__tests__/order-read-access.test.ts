import { canReadOrder } from '../order-read-access';

const base = {
  callerId: 'caller-1',
  callerType: 'CLIENT',
  orderUserId: 'owner-1',
  assignedDriverIds: [] as string[],
};

describe('canReadOrder', () => {
  it.each(['ADMIN', 'SUPER_ADMIN', 'HELPDESK'])('allows staff role %s on any order', (role) => {
    expect(canReadOrder({ ...base, callerType: role })).toBe(true);
  });

  it('compares the staff role case-insensitively', () => {
    expect(canReadOrder({ ...base, callerType: 'admin' })).toBe(true);
  });

  it('allows the order owner', () => {
    expect(canReadOrder({ ...base, callerId: 'owner-1' })).toBe(true);
  });

  it('allows a driver assigned in the second of two dispatches', () => {
    expect(
      canReadOrder({
        ...base,
        callerId: 'driver-2',
        callerType: 'DRIVER',
        assignedDriverIds: ['driver-1', 'driver-2'],
      }),
    ).toBe(true);
  });

  it('denies another client', () => {
    expect(canReadOrder({ ...base, callerId: 'other-client' })).toBe(false);
  });

  it('denies a driver with no dispatch on the order', () => {
    expect(
      canReadOrder({
        ...base,
        callerId: 'driver-9',
        callerType: 'DRIVER',
        assignedDriverIds: ['driver-1'],
      }),
    ).toBe(false);
  });

  it('denies a caller whose role is unknown (null) and has no other link', () => {
    expect(canReadOrder({ ...base, callerType: null })).toBe(false);
  });

  it('denies a non-staff caller when the order has no owner', () => {
    expect(
      canReadOrder({ ...base, orderUserId: null, assignedDriverIds: [null] }),
    ).toBe(false);
  });
});

jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

import { ensureAddress } from '../address-utils';

function makeExecutor() {
  return {
    address: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'addr-1' }),
    },
  };
}

const location = {
  name: 'Linden Office',
  address: '110 Linden Av',
  city: 'South San Francisco',
  state: 'California',
  zip: '94080',
};

describe('ensureAddress — state normalization', () => {
  it('looks up and stores the USPS code when the partner sends a full state name', async () => {
    const executor = makeExecutor();

    await ensureAddress(location, executor as any);

    expect(executor.address.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ state: 'CA' }) }),
    );
    expect(executor.address.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ state: 'CA' }) }),
    );
  });

  it('keeps a non-US region as sent', async () => {
    const executor = makeExecutor();

    await ensureAddress({ ...location, state: 'Guanajuato' }, executor as any);

    expect(executor.address.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ state: 'Guanajuato' }) }),
    );
  });
});

describe('ensureAddress — unit / suite', () => {
  it('stores the unit in street2 and only reuses an address with the same unit', async () => {
    const executor = makeExecutor();

    await ensureAddress({ ...location, unit: ' Floor 3 ' }, executor as any);

    expect(executor.address.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ street2: 'Floor 3' }) }),
    );
    expect(executor.address.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ street2: 'Floor 3' }) }),
    );
  });

  it('without a unit, only reuses an address that has no unit either', async () => {
    const executor = makeExecutor();

    await ensureAddress(location, executor as any);

    expect(executor.address.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ street2: null }) }),
    );
    expect(executor.address.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ street2: null }) }),
    );
  });

  it('treats a blank unit as no unit', async () => {
    const executor = makeExecutor();

    await ensureAddress({ ...location, unit: '   ' }, executor as any);

    expect(executor.address.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ street2: null }) }),
    );
  });
});

describe('ensureAddress — soft delete', () => {
  it('never reuses a soft-deleted address', async () => {
    const executor = makeExecutor();

    await ensureAddress(location, executor as any);

    expect(executor.address.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
    );
  });
});

import {
  ROLES,
  canChangeAccountStatus,
  canGrantRole,
  evaluateRoleChange,
  parseRole,
  parseSelfServiceRole,
  assignableRoles,
} from '../role-assignment';

describe('parseRole', () => {
  it.each(ROLES)('accepts %s in upper case', (role) => {
    expect(parseRole(role)).toBe(role);
  });

  it.each([
    ['client', 'CLIENT'],
    ['Vendor', 'VENDOR'],
    ['super_admin', 'SUPER_ADMIN'],
    [' helpdesk ', 'HELPDESK'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(parseRole(input)).toBe(expected);
  });

  it.each(['', 'owner', 'superadmin', 'ADMIN,CLIENT', null, undefined, 42, {}, ['ADMIN']])(
    'returns null for %p',
    (input) => {
      expect(parseRole(input)).toBeNull();
    }
  );
});

describe('parseSelfServiceRole', () => {
  it.each(['client', 'vendor', 'driver', 'CLIENT', 'VENDOR', 'DRIVER'])('accepts %s', (input) => {
    expect(parseSelfServiceRole(input)).toBe(input.toUpperCase());
  });

  it.each(['admin', 'helpdesk', 'super_admin', 'ADMIN', 'HELPDESK', 'SUPER_ADMIN', 'owner', '', null, undefined])(
    'returns null for %p',
    (input) => {
      expect(parseSelfServiceRole(input)).toBeNull();
    }
  );
});

describe('canGrantRole', () => {
  const expected: Record<string, string[]> = {
    SUPER_ADMIN: ['SUPER_ADMIN', 'ADMIN', 'HELPDESK', 'CLIENT', 'VENDOR', 'DRIVER'],
    ADMIN: ['HELPDESK', 'CLIENT', 'VENDOR', 'DRIVER'],
    HELPDESK: ['CLIENT', 'VENDOR', 'DRIVER'],
    CLIENT: [],
    VENDOR: [],
    DRIVER: [],
  };

  const cases = ROLES.flatMap((actor) =>
    ROLES.map((role) => [actor, role, expected[actor]!.includes(role)] as const)
  );

  it.each(cases)('%s granting %s -> %s', (actor, role, allowed) => {
    expect(canGrantRole(actor, role)).toBe(allowed);
  });

  it('compares roles case-insensitively', () => {
    expect(canGrantRole('admin', 'helpdesk')).toBe(true);
    expect(canGrantRole('helpdesk', 'admin')).toBe(false);
  });

  it.each([null, undefined, '', 'owner'])('grants nothing when the actor role is %p', (actor) => {
    expect(canGrantRole(actor, 'CLIENT')).toBe(false);
  });

  it.each([null, undefined, '', 'owner'])('never grants the unknown role %p', (role) => {
    expect(canGrantRole('SUPER_ADMIN', role)).toBe(false);
  });
});

describe('canChangeAccountStatus', () => {
  it.each([
    ['SUPER_ADMIN', 'SUPER_ADMIN', true],
    ['SUPER_ADMIN', 'ADMIN', true],
    ['ADMIN', 'HELPDESK', true],
    ['ADMIN', 'DRIVER', true],
    ['ADMIN', 'ADMIN', false],
    ['ADMIN', 'SUPER_ADMIN', false],
    ['HELPDESK', 'CLIENT', true],
    ['HELPDESK', 'HELPDESK', false],
    ['HELPDESK', 'ADMIN', false],
    ['HELPDESK', 'SUPER_ADMIN', false],
    ['CLIENT', 'CLIENT', false],
    ['DRIVER', 'VENDOR', false],
  ])('%s on a %s account -> %s', (actor, target, allowed) => {
    expect(canChangeAccountStatus(actor, target)).toBe(allowed);
  });

  it('is false when the target role is unknown', () => {
    expect(canChangeAccountStatus('SUPER_ADMIN', undefined)).toBe(false);
  });
});

describe('evaluateRoleChange', () => {
  const base = { actorId: 'actor', targetId: 'target' };

  it('rejects an unknown requested role', () => {
    expect(
      evaluateRoleChange({ ...base, actorRole: 'SUPER_ADMIN', currentRole: 'CLIENT', requestedRole: 'owner' })
    ).toEqual({ allowed: false, reason: 'invalid_role' });
  });

  it('treats a requested role equal to the current one as an allowed no-op', () => {
    expect(
      evaluateRoleChange({ ...base, actorRole: 'HELPDESK', currentRole: 'ADMIN', requestedRole: 'admin' })
    ).toEqual({ allowed: true, changed: false, role: 'ADMIN' });
  });

  it('allows a user to echo their own current role', () => {
    expect(
      evaluateRoleChange({
        actorId: 'same',
        targetId: 'same',
        actorRole: 'CLIENT',
        currentRole: 'CLIENT',
        requestedRole: 'client',
      })
    ).toEqual({ allowed: true, changed: false, role: 'CLIENT' });
  });

  it.each(['CLIENT', 'HELPDESK', 'ADMIN', 'SUPER_ADMIN'])(
    'does not let a %s change their own role',
    (role) => {
      expect(
        evaluateRoleChange({
          actorId: 'same',
          targetId: 'same',
          actorRole: role,
          currentRole: role,
          requestedRole: role === 'VENDOR' ? 'CLIENT' : 'VENDOR',
        })
      ).toEqual({ allowed: false, reason: 'own_role' });
    }
  );

  it.each([
    ['SUPER_ADMIN', 'CLIENT', 'SUPER_ADMIN'],
    ['SUPER_ADMIN', 'SUPER_ADMIN', 'DRIVER'],
    ['ADMIN', 'CLIENT', 'HELPDESK'],
    ['ADMIN', 'HELPDESK', 'DRIVER'],
    ['HELPDESK', 'CLIENT', 'VENDOR'],
    ['HELPDESK', 'DRIVER', 'CLIENT'],
  ])('%s may change a %s account to %s', (actorRole, currentRole, requestedRole) => {
    expect(evaluateRoleChange({ ...base, actorRole, currentRole, requestedRole })).toEqual({
      allowed: true,
      changed: true,
      role: requestedRole,
    });
  });

  it.each([
    ['ADMIN', 'CLIENT', 'ADMIN'],
    ['ADMIN', 'CLIENT', 'SUPER_ADMIN'],
    ['ADMIN', 'ADMIN', 'CLIENT'],
    ['ADMIN', 'SUPER_ADMIN', 'CLIENT'],
    ['HELPDESK', 'CLIENT', 'HELPDESK'],
    ['HELPDESK', 'CLIENT', 'ADMIN'],
    ['HELPDESK', 'HELPDESK', 'CLIENT'],
    ['HELPDESK', 'ADMIN', 'CLIENT'],
    ['CLIENT', 'VENDOR', 'DRIVER'],
    ['DRIVER', 'CLIENT', 'VENDOR'],
    [null, 'CLIENT', 'VENDOR'],
  ])('%s may not change a %s account to %s', (actorRole, currentRole, requestedRole) => {
    expect(evaluateRoleChange({ ...base, actorRole, currentRole, requestedRole })).toEqual({
      allowed: false,
      reason: 'not_permitted',
    });
  });

  it('does not permit a change when the current role is unknown', () => {
    expect(
      evaluateRoleChange({ ...base, actorRole: 'ADMIN', currentRole: undefined, requestedRole: 'CLIENT' })
    ).toEqual({ allowed: false, reason: 'not_permitted' });
  });
});

describe('assignableRoles', () => {
  const base = { actorId: 'actor-1', targetId: 'target-1' };
  const roles = (actorRole: unknown, currentRole: unknown) =>
    assignableRoles({ ...base, actorRole, currentRole });

  it('lets a super admin move an account to any other role', () => {
    expect(roles('SUPER_ADMIN', 'CLIENT')).toEqual([
      'SUPER_ADMIN',
      'ADMIN',
      'HELPDESK',
      'VENDOR',
      'DRIVER',
    ]);
  });

  it('lets an admin move an account among helpdesk, client, vendor and driver', () => {
    expect(roles('ADMIN', 'CLIENT')).toEqual(['HELPDESK', 'VENDOR', 'DRIVER']);
    expect(roles('admin', 'helpdesk')).toEqual(['CLIENT', 'VENDOR', 'DRIVER']);
  });

  it('lets a helpdesk user move an account among client, vendor and driver', () => {
    expect(roles('HELPDESK', 'DRIVER')).toEqual(['CLIENT', 'VENDOR']);
  });

  it.each([
    ['ADMIN', 'ADMIN'],
    ['ADMIN', 'SUPER_ADMIN'],
    ['HELPDESK', 'HELPDESK'],
    ['HELPDESK', 'ADMIN'],
    ['CLIENT', 'DRIVER'],
    [null, 'CLIENT'],
    ['ADMIN', undefined],
  ])('gives %s nothing to assign on a %s account', (actorRole, currentRole) => {
    expect(roles(actorRole, currentRole)).toEqual([]);
  });

  it('gives nothing to assign on your own account', () => {
    expect(
      assignableRoles({ actorId: 'same', targetId: 'same', actorRole: 'SUPER_ADMIN', currentRole: 'SUPER_ADMIN' })
    ).toEqual([]);
  });
});


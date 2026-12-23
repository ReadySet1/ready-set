import { renderHook, act } from '@testing-library/react';
import { useUserData } from '../useUserData';
import { userFormSchema } from '../useUserForm';

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

jest.mock('@/contexts/UserContext', () => ({
  useUser: () => ({ session: { access_token: 'mock-token' } }),
}));

jest.mock('@/hooks/use-upload-file', () => ({
  useUploadFile: jest.fn(),
}));

jest.mock('@/utils/supabase/client', () => ({
  createClient: jest.fn(),
}));

// The shape GET /api/users/[userId] returns: status and type in uppercase,
// counties as the stored comma-separated string plus its parsed array.
const apiUser = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-1',
  name: 'Acme Catering',
  contact_name: 'Jane Doe',
  email: 'jane@example.com',
  contact_number: '4155550100',
  type: 'CLIENT',
  status: 'PENDING',
  company_name: 'Acme',
  website: null,
  street1: '1 Main St',
  street2: null,
  city: 'San Francisco',
  state: 'CA',
  zip: '94105',
  location_number: null,
  parking_loading: null,
  counties: 'Alameda, Contra Costa',
  countiesServed: ['Alameda', 'Contra Costa'],
  timeNeeded: 'Lunch,Dinner',
  cateringBrokerage: null,
  provisions: null,
  frequency: null,
  headCount: null,
  sideNotes: null,
  ...overrides,
});

const loadUser = async (overrides: Record<string, unknown> = {}) => {
  (global.fetch as jest.Mock).mockResolvedValue({
    ok: true,
    json: () => Promise.resolve(apiUser(overrides)),
  });
  const { result } = renderHook(() => useUserData('user-1', 0, jest.fn()));
  let loaded: Awaited<ReturnType<typeof result.current.fetchUser>> = null;
  await act(async () => {
    loaded = await result.current.fetchUser();
  });
  return loaded as NonNullable<typeof loaded>;
};

describe('useUserData fetchUser', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  it.each([
    ['ACTIVE', 'active'],
    ['PENDING', 'pending'],
    ['DELETED', 'deleted'],
    ['active', 'active'],
  ])('maps API status %s to form status %s', async (apiStatus, formStatus) => {
    const user = await loadUser({ status: apiStatus });
    expect(user.status).toBe(formStatus);
  });

  it('falls back to pending for a missing or unknown status', async () => {
    expect((await loadUser({ status: null })).status).toBe('pending');
    expect((await loadUser({ status: 'ARCHIVED' })).status).toBe('pending');
  });

  it.each(['CLIENT', 'VENDOR'])(
    'uses name as the display name of a %s that has no contact name',
    async (type) => {
      const user = await loadUser({ type, contact_name: null, name: 'Jane Doe' });
      expect(user.displayName).toBe('Jane Doe');
    },
  );

  it('prefers the contact name of a client when both are stored', async () => {
    const user = await loadUser({ contact_name: 'Jane Doe', name: 'Acme Catering' });
    expect(user.displayName).toBe('Jane Doe');
  });

  it('loads counties as an array from the stored comma-separated string', async () => {
    const user = await loadUser();
    expect(user.counties).toEqual(['Alameda', 'Contra Costa']);
  });

  it('loads an empty counties array when none are stored', async () => {
    const user = await loadUser({ counties: null, countiesServed: [] });
    expect(user.counties).toEqual([]);
  });

  it.each(['CLIENT', 'VENDOR', 'DRIVER', 'HELPDESK', 'ADMIN'])(
    'produces values the form schema accepts for a %s',
    async (type) => {
      const user = await loadUser({ type });
      const parsed = userFormSchema.safeParse(user);
      expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
    },
  );
});

import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { useUserForm } from '../useUserForm';
import toast from 'react-hot-toast';

// Mock react-hot-toast
jest.mock('react-hot-toast', () => ({
  success: jest.fn(),
  error: jest.fn(),
}));

// Mock the UserContext
jest.mock('@/contexts/UserContext', () => ({
  useUser: () => ({
    session: {
      access_token: 'mock-token',
      user: { id: 'user-1' }
    }
  })
}));

// Mock Supabase client
jest.mock('@/utils/supabase/client', () => ({
  createClient: jest.fn(() => ({
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { access_token: 'mock-token' } }
      })
    }
  }))
}));

// Mock fetch
global.fetch = jest.fn();

describe('useUserForm', () => {
  const mockFetchUser = jest.fn();
  const mockOnSaveSuccess = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (fetch as jest.Mock).mockClear();
  });

  it('tells the user which fields failed validation instead of failing silently', () => {
    const { result } = renderHook(() =>
      useUserForm('user-1', mockFetchUser, mockOnSaveSuccess)
    );

    act(() => {
      result.current.onInvalid({
        status: { type: 'invalid_enum_value', message: 'Invalid enum value' },
        counties: { type: 'invalid_type', message: 'Expected array' },
      });
    });

    expect(toast.error).toHaveBeenCalledTimes(1);
    const message = (toast.error as jest.Mock).mock.calls[0][0] as string;
    expect(message).toContain('status');
    expect(message).toContain('counties');
    expect(fetch).not.toHaveBeenCalled();
  });

  describe('what Save sends', () => {
    const formValues = (overrides: Record<string, unknown> = {}) => ({
      id: 'user-1',
      displayName: 'Jane Doe',
      email: 'jane@example.com',
      contact_number: '4155550100',
      type: 'client' as const,
      street1: '1 Main St',
      street2: '',
      city: 'San Francisco',
      state: 'CA',
      zip: '94105',
      company_name: 'Acme',
      website: '',
      location_number: '',
      parking_loading: '',
      counties: ['Alameda', 'Contra Costa'],
      countiesServed: ['Alameda', 'Contra Costa'],
      timeNeeded: [],
      cateringBrokerage: [],
      provisions: [],
      frequency: null,
      headCount: null,
      status: 'active' as const,
      name: 'Jane Doe',
      contact_name: 'Jane Doe',
      sideNotes: null,
      ...overrides,
    });

    const submit = async (overrides: Record<string, unknown> = {}) => {
      mockFetchUser.mockResolvedValue(null);
      (fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });
      const { result } = renderHook(() =>
        useUserForm('user-1', mockFetchUser, mockOnSaveSuccess)
      );
      await act(async () => {
        await result.current.onSubmit(formValues(overrides) as never);
      });
      const [, init] = (fetch as jest.Mock).mock.calls[0];
      return JSON.parse(init.body) as Record<string, unknown>;
    };

    it('sends the counties of a client as a comma-separated string', async () => {
      const body = await submit();
      expect(body.counties).toBe('Alameda,Contra Costa');
    });

    it.each(['driver', 'helpdesk', 'admin', 'super_admin'])(
      'leaves counties out for a %s so the stored value is untouched',
      async (type) => {
        const body = await submit({ type });
        expect(body).not.toHaveProperty('counties');
      },
    );

    it.each(['client', 'vendor', 'driver'])(
      'never sends an empty name for a %s',
      async (type) => {
        const body = await submit({ type, displayName: '   ' });
        expect(body).not.toHaveProperty('name');
        expect(body).not.toHaveProperty('contact_name');
      },
    );

    it.each(['client', 'vendor'])(
      'keeps a stored name that differs from the contact name of a %s',
      async (type) => {
        const body = await submit({
          type,
          name: 'Acme Catering',
          contact_name: 'Jane Doe',
          displayName: 'Janet Doe',
        });
        expect(body).not.toHaveProperty('name');
        expect(body.contact_name).toBe('Janet Doe');
      },
    );

    it('updates both names of a client that only has a name', async () => {
      const body = await submit({
        name: 'Jane Doe',
        contact_name: null,
        displayName: 'Janet Doe',
      });
      expect(body.name).toBe('Janet Doe');
      expect(body.contact_name).toBe('Janet Doe');
    });

    it.each(['client', 'driver', 'helpdesk', 'admin', 'super_admin'])(
      'leaves catering brokerage and provisions out for a %s',
      async (type) => {
        const body = await submit({ type });
        expect(body).not.toHaveProperty('cateringBrokerage');
        expect(body).not.toHaveProperty('provisions');
      },
    );

    it('sends catering brokerage and provisions of a vendor', async () => {
      const body = await submit({
        type: 'vendor',
        cateringBrokerage: ['Foodee', 'Ezcater'],
        provisions: ['Utensils'],
      });
      expect(body.cateringBrokerage).toBe('Foodee,Ezcater');
      expect(body.provisions).toBe('Utensils');
    });

    it('sends the display name as name and contact name for a client', async () => {
      const body = await submit({ displayName: 'New Name' });
      expect(body.name).toBe('New Name');
      expect(body.contact_name).toBe('New Name');
    });
  });

  it('should initialize with default values', () => {
    const { result } = renderHook(() => 
      useUserForm('user-1', mockFetchUser, mockOnSaveSuccess)
    );

    expect(result.current.watchedValues).toBeDefined();
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it('should handle form submission successfully', async () => {
    const mockUserData = {
      id: 'user-1',
      displayName: 'Test User',
      email: 'test@example.com',
      type: 'client' as const,
      street1: '123 Test St',
      city: 'Test City',
      state: 'CA',
      zip: '12345',
      counties: [],
      countiesServed: [],
      timeNeeded: [],
      cateringBrokerage: [],
      provisions: [],
      frequency: null,
      headCount: null,
      status: 'pending' as const,
      name: null,
      contact_name: null,
      sideNotes: null,
      contact_number: '',
      street2: '',
      company_name: '',
      website: '',
      location_number: '',
      parking_loading: ''
    };

    mockFetchUser.mockResolvedValue(mockUserData);

    const { result } = renderHook(() =>
      useUserForm('user-1', mockFetchUser, mockOnSaveSuccess)
    );

    // Mock successful API response
    (fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true })
    });

    await act(async () => {
      await result.current.onSubmit(mockUserData);
    });

    // Verify fetch was called with the correct endpoint and method
    expect(fetch).toHaveBeenCalledWith(
      '/api/users/user-1',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-token'
        })
      })
    );

    // Verify the body contains transformed data
    const fetchCall = (fetch as jest.Mock).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);

    // Hook transforms displayName -> name and contact_name for client type
    expect(body.name).toBe('Test User');
    expect(body.contact_name).toBe('Test User');
    expect(body.type).toBe('client');
    // Arrays are joined to strings (empty arrays become empty strings)
    expect(body.counties).toBe('');
    expect(body.timeNeeded).toBe('');

    expect(toast.success).toHaveBeenCalledWith('User saved successfully!');
  });

  it('should handle form submission error', async () => {
    const mockUserData = {
      id: 'user-1',
      displayName: 'Test User',
      email: 'test@example.com',
      type: 'client' as const,
      street1: '123 Test St',
      city: 'Test City',
      state: 'CA',
      zip: '12345',
      counties: [],
      countiesServed: [],
      timeNeeded: [],
      cateringBrokerage: [],
      provisions: [],
      frequency: null,
      headCount: null,
      status: 'pending' as const,
      name: null,
      contact_name: null,
      sideNotes: null,
      contact_number: '',
      street2: '',
      company_name: '',
      website: '',
      location_number: '',
      parking_loading: ''
    };

    mockFetchUser.mockResolvedValue(mockUserData);

    const { result } = renderHook(() => 
      useUserForm('user-1', mockFetchUser, mockOnSaveSuccess)
    );

    // Mock failed API response
    (fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error'
    });

    await act(async () => {
      await result.current.onSubmit(mockUserData);
    });

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to save user: Failed to update user'
    );
  });
});

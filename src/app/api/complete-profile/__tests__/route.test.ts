/**
 * /api/complete-profile accepts only the self-service roles (client, vendor,
 * driver) and defaults to client when no userType is sent.
 */
import { POST } from "../route";
import { createClient } from "@/utils/supabase/server";
import { prisma } from "@/utils/prismaDB";
import { createPostRequest } from "@/__tests__/helpers/api-test-helpers";

jest.mock("@/utils/supabase/server", () => ({
  createClient: jest.fn(),
}));

jest.mock("@/utils/prismaDB", () => ({
  prisma: {
    profile: { findUnique: jest.fn(), create: jest.fn() },
    address: { create: jest.fn() },
    userAddress: { create: jest.fn() },
  },
}));

const mockPrisma = prisma as any;
const updateUser = jest.fn();

const baseBody = {
  contact_name: "Pat Person",
  phone: "555-0100",
  company: "Example Co",
};

const completeProfile = (body: Record<string, unknown>) =>
  POST(createPostRequest("http://localhost:3000/api/complete-profile", { ...baseBody, ...body }));

describe("/api/complete-profile role rules", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    updateUser.mockResolvedValue({ data: {}, error: null });
    (createClient as jest.Mock).mockResolvedValue({
      auth: {
        getUser: jest.fn().mockResolvedValue({
          data: { user: { id: "user-1", email: "person@example.com", user_metadata: {} } },
        }),
        updateUser,
      },
    });
    mockPrisma.profile.findUnique.mockResolvedValue(null);
    mockPrisma.profile.create.mockImplementation(async ({ data }: any) => ({
      id: data.id,
      type: data.type,
      email: data.email,
    }));
  });

  it.each(["admin", "helpdesk", "super_admin", "ADMIN", "HELPDESK", "SUPER_ADMIN"])(
    "returns 400 and creates nothing when userType is %s",
    async (userType) => {
      const response = await completeProfile({ userType });

      expect(response.status).toBe(400);
      expect(mockPrisma.profile.create).not.toHaveBeenCalled();
      expect(updateUser).not.toHaveBeenCalled();
    }
  );

  it("returns 400 for an unrecognised userType instead of defaulting", async () => {
    const response = await completeProfile({ userType: "owner" });

    expect(response.status).toBe(400);
    expect(mockPrisma.profile.create).not.toHaveBeenCalled();
  });

  it.each([
    ["client", "CLIENT"],
    ["vendor", "VENDOR"],
    ["driver", "DRIVER"],
  ])("creates a %s profile with type %s", async (userType, expectedType) => {
    const response = await completeProfile({ userType });

    expect(response.status).toBe(200);
    expect(mockPrisma.profile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: expectedType }),
    });
    expect(updateUser).toHaveBeenCalledWith({
      data: expect.objectContaining({ userType: expectedType }),
    });
  });

  it("defaults to client when userType is absent", async () => {
    const response = await completeProfile({});

    expect(response.status).toBe(200);
    expect(mockPrisma.profile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: "CLIENT" }),
    });
  });
});

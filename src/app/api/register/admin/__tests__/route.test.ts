/**
 * /api/register/admin creates an account only with a role the signed-in staff
 * member is allowed to grant.
 */
import { POST } from "../route";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { prisma } from "@/utils/prismaDB";
import { createPostRequest } from "@/__tests__/helpers/api-test-helpers";

jest.mock("@/utils/supabase/server", () => ({
  createClient: jest.fn(),
  createAdminClient: jest.fn(),
}));

jest.mock("@/utils/prismaDB", () => ({
  prisma: {
    profile: { findUnique: jest.fn(), create: jest.fn() },
    address: { create: jest.fn(), findFirst: jest.fn() },
    userAddress: { create: jest.fn() },
  },
}));

jest.mock("@/services/email-notification", () => ({
  sendUserWelcomeEmail: jest.fn().mockResolvedValue(true),
}));

const mockPrisma = prisma as any;
const createUser = jest.fn();

const STAFF_EMAIL = "staff@example.com";
const NEW_EMAIL = "new.person@example.com";

const baseBody = {
  name: "New Person",
  email: NEW_EMAIL,
  phoneNumber: "555-0100",
  street1: "1 Main St",
  city: "San Francisco",
  state: "CA",
  zip: "94102",
  generateTemporaryPassword: true,
};

function signInAs(actorType: string) {
  (createClient as jest.Mock).mockResolvedValue({
    auth: {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "staff-1", email: STAFF_EMAIL } },
      }),
    },
  });
  mockPrisma.profile.findUnique.mockImplementation(async ({ where }: any) =>
    where.email === STAFF_EMAIL || where.id === "staff-1"
      ? { id: "staff-1", type: actorType, deletedAt: null }
      : null
  );
}

const registerAs = (actorType: string, userType: unknown) => {
  signInAs(actorType);
  return POST(
    createPostRequest("http://localhost:3000/api/register/admin", { ...baseBody, userType })
  );
};

describe("/api/register/admin role rules", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    createUser.mockResolvedValue({ data: { user: { id: "new-user-id" } }, error: null });
    (createAdminClient as jest.Mock).mockResolvedValue({ auth: { admin: { createUser } } });
    mockPrisma.profile.create.mockImplementation(async ({ data }: any) => ({ ...data }));
    mockPrisma.address.create.mockResolvedValue({ id: "address-id" });
    mockPrisma.address.findFirst.mockResolvedValue({ id: "address-id" });
    mockPrisma.userAddress.create.mockResolvedValue({});
  });

  it.each([
    ["SUPER_ADMIN", "admin", "ADMIN"],
    ["SUPER_ADMIN", "super_admin", "SUPER_ADMIN"],
    ["SUPER_ADMIN", "helpdesk", "HELPDESK"],
    ["ADMIN", "helpdesk", "HELPDESK"],
    ["ADMIN", "driver", "DRIVER"],
    ["HELPDESK", "driver", "DRIVER"],
  ])("%s creates a %s account", async (actorType, userType, expectedType) => {
    const response = await registerAs(actorType, userType);

    expect(response.status).toBe(200);
    expect(mockPrisma.profile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: expectedType }),
    });
  });

  it.each([
    ["ADMIN", "admin"],
    ["ADMIN", "super_admin"],
    ["HELPDESK", "helpdesk"],
    ["HELPDESK", "admin"],
    ["HELPDESK", "super_admin"],
  ])("returns 403 and creates nothing when %s requests a %s account", async (actorType, userType) => {
    const response = await registerAs(actorType, userType);

    expect(response.status).toBe(403);
    expect(createUser).not.toHaveBeenCalled();
    expect(mockPrisma.profile.create).not.toHaveBeenCalled();
  });

  it("returns 400 for an unrecognised userType", async () => {
    const response = await registerAs("SUPER_ADMIN", "owner");

    expect(response.status).toBe(400);
    expect(createUser).not.toHaveBeenCalled();
    expect(mockPrisma.profile.create).not.toHaveBeenCalled();
  });

  it("returns 403 for a signed-in user who is not staff", async () => {
    const response = await registerAs("CLIENT", "driver");

    expect(response.status).toBe(403);
    expect(createUser).not.toHaveBeenCalled();
  });
});

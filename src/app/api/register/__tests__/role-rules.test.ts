/**
 * /api/register accepts only the self-service roles (client, vendor, driver).
 */
import { POST } from "../route";
import { createClient } from "@/utils/supabase/server";
import { prisma } from "@/utils/prismaDB";
import { sendUserWelcomeEmail } from "@/services/email-notification";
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

jest.mock("@/services/email-notification", () => ({
  sendUserWelcomeEmail: jest.fn(),
}));

const mockPrisma = prisma as any;
const signUp = jest.fn();

const baseBody = {
  email: "person@example.com",
  password: "SecurePassword123!",
  phoneNumber: "555-0100",
  name: "Pat Person",
  company: "Example Co",
  contact_name: "Pat Person",
  timeNeeded: ["Lunch"],
  frequency: "Weekly",
  countiesServed: ["San Francisco"],
  head_count: "10",
  street1: "1 Main St",
  city: "San Francisco",
  state: "CA",
  zip: "94102",
};

const register = (userType: unknown) =>
  POST(createPostRequest("http://localhost:3000/api/register", { ...baseBody, userType }));

describe("/api/register role rules", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    signUp.mockResolvedValue({ data: { user: { id: "new-user-id" } }, error: null });
    (createClient as jest.Mock).mockResolvedValue({ auth: { signUp } });
    mockPrisma.profile.findUnique.mockResolvedValue(null);
    mockPrisma.profile.create.mockResolvedValue({ id: "new-user-id" });
    mockPrisma.address.create.mockResolvedValue({ id: "address-id" });
    mockPrisma.userAddress.create.mockResolvedValue({});
    (sendUserWelcomeEmail as jest.Mock).mockResolvedValue(true);
  });

  it.each(["admin", "helpdesk", "super_admin", "ADMIN", "HELPDESK", "SUPER_ADMIN"])(
    "returns 400 and creates nothing when userType is %s",
    async (userType) => {
      const response = await register(userType);

      expect(response.status).toBe(400);
      expect(signUp).not.toHaveBeenCalled();
      expect(mockPrisma.profile.create).not.toHaveBeenCalled();
    }
  );

  it("returns 400 for an unrecognised userType instead of defaulting", async () => {
    const response = await register("owner");

    expect(response.status).toBe(400);
    expect(signUp).not.toHaveBeenCalled();
    expect(mockPrisma.profile.create).not.toHaveBeenCalled();
  });

  it.each([
    ["client", "CLIENT"],
    ["vendor", "VENDOR"],
    ["driver", "DRIVER"],
  ])("registers a %s with profile type %s", async (userType, expectedType) => {
    const response = await register(userType);

    expect(response.status).toBe(200);
    expect(mockPrisma.profile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: expectedType }),
    });
    expect(signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: expect.objectContaining({ userType: expectedType }),
        }),
      })
    );
  });
});

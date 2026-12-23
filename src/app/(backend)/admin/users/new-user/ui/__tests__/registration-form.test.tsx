import React from "react";
import { render, screen } from "@testing-library/react";
import DriverHelpdeskRegistrationForm from "../registration-form";

const mockUseUser = jest.fn();

jest.mock("@/contexts/UserContext", () => ({
  useUser: () => mockUseUser(),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

// Radix Select renders its options in a portal that jsdom cannot open.
jest.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    disabled,
  }: {
    children: React.ReactNode;
    disabled?: boolean;
  }) => (
    <div data-testid="user-type-select" data-disabled={String(Boolean(disabled))}>
      {children}
    </div>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => (
    <span>{placeholder}</span>
  ),
  SelectContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({
    children,
    value,
  }: {
    children: React.ReactNode;
    value: string;
  }) => (
    <div role="option" aria-selected={false} data-value={value}>
      {children}
    </div>
  ),
}));

const offeredUserTypes = () =>
  screen.getAllByRole("option").map((option) => option.getAttribute("data-value"));

const renderAs = (userRole: string | null, isLoading = false) => {
  mockUseUser.mockReturnValue({ userRole, isLoading });
  return render(<DriverHelpdeskRegistrationForm />);
};

describe("DriverHelpdeskRegistrationForm user type options", () => {
  beforeEach(() => {
    mockUseUser.mockReset();
  });

  it("offers a helpdesk user only the driver type", () => {
    renderAs("helpdesk");
    expect(offeredUserTypes()).toEqual(["driver"]);
  });

  it("offers an admin the driver and helpdesk types", () => {
    renderAs("admin");
    expect(offeredUserTypes()).toEqual(["driver", "helpdesk"]);
  });

  it("offers a super admin the driver and helpdesk types", () => {
    renderAs("super_admin");
    expect(offeredUserTypes()).toEqual(["driver", "helpdesk"]);
  });

  it("offers no type and disables the select while the role is unknown", () => {
    renderAs(null, true);
    expect(screen.queryAllByRole("option")).toEqual([]);
    expect(screen.getByTestId("user-type-select")).toHaveAttribute(
      "data-disabled",
      "true",
    );
  });

  it("keeps submit disabled without a warning while the role is loading", () => {
    renderAs(null, true);
    expect(screen.getByRole("button", { name: "Create Account" })).toBeDisabled();
    expect(
      screen.queryByText(/could not confirm which account types/i),
    ).not.toBeInTheDocument();
  });

  it("explains and blocks submit when the role cannot be resolved", () => {
    renderAs(null, false);
    expect(
      screen.getByText(/could not confirm which account types/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeDisabled();
  });

  it("keeps submit enabled when at least one type can be created", () => {
    renderAs("helpdesk");
    expect(screen.getByRole("button", { name: "Create Account" })).toBeEnabled();
  });

  it("describes only the types the signed-in user can create", () => {
    renderAs("helpdesk");
    expect(screen.getByText("Register a new driver")).toBeInTheDocument();
    expect(screen.queryByText(/helpdesk staff member/i)).not.toBeInTheDocument();
  });
});

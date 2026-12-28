import React from "react";
import { render, screen, act } from "@testing-library/react";
import { useForm } from "react-hook-form";
import UserStatusCard from "../UserStatusCard";
import type { UserFormValues } from "../../types";

const mockUseUser = jest.fn();
jest.mock("@/contexts/UserContext", () => ({
  useUser: () => mockUseUser(),
}));

// Radix Select renders its options in a portal that jsdom cannot open.
let pickRole: (value: string) => void = () => {};
jest.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children: React.ReactNode;
    value?: string;
    onValueChange: (value: string) => void;
  }) => {
    pickRole = onValueChange;
    return (
      <div data-testid="role-select" data-value={value}>
        {children}
      </div>
    );
  },
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => (
    <div role="option" aria-selected={false} data-value={value}>
      {children}
    </div>
  ),
}));

const offeredRoles = () =>
  screen.queryAllByRole("option").map((option) => option.getAttribute("data-value"));

const handleRoleChange = jest.fn();

function Harness({ type }: { type: string }) {
  const { control, watch } = useForm<UserFormValues>({
    defaultValues: { id: "target-id", type, status: "active" } as UserFormValues,
  });
  return (
    <UserStatusCard
      watchedValues={watch()}
      control={control}
      isUpdatingStatus={false}
      loading={false}
      handleStatusChange={jest.fn()}
      handleRoleChange={handleRoleChange}
    />
  );
}

const renderCard = (userRole: string | null, targetRole: string, actorId = "actor-id") => {
  mockUseUser.mockReturnValue({ userRole, user: { id: actorId } });
  return render(<Harness type={targetRole} />);
};

describe("UserStatusCard role dropdown", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    handleRoleChange.mockResolvedValue(true);
  });

  it("offers a super admin every role", () => {
    renderCard("super_admin", "client");
    expect(offeredRoles()).toEqual([
      "vendor",
      "client",
      "driver",
      "helpdesk",
      "admin",
      "super_admin",
    ]);
  });

  it("offers an admin helpdesk, client, vendor and driver only", () => {
    renderCard("admin", "client");
    expect(offeredRoles()).toEqual(["vendor", "client", "driver", "helpdesk"]);
  });

  it("offers a helpdesk user client, vendor and driver only", () => {
    renderCard("helpdesk", "driver");
    expect(offeredRoles()).toEqual(["vendor", "client", "driver"]);
  });

  it.each([
    ["admin", "admin", "Admin"],
    ["admin", "super_admin", "Super Admin"],
    ["helpdesk", "helpdesk", "Helpdesk"],
    ["helpdesk", "admin", "Admin"],
    [null, "client", "Client"],
  ])("shows the role as read-only when a %s views a %s account", (userRole, targetRole, label) => {
    renderCard(userRole, targetRole);
    expect(screen.queryByTestId("role-select")).not.toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("shows the role as read-only on your own account", () => {
    renderCard("super_admin", "super_admin", "target-id");
    expect(screen.queryByTestId("role-select")).not.toBeInTheDocument();
  });

  it("keeps the picked role when the change succeeds", async () => {
    renderCard("admin", "client");
    await act(async () => {
      pickRole("driver");
    });
    expect(handleRoleChange).toHaveBeenCalledWith("driver");
    expect(screen.getByTestId("role-select")).toHaveAttribute("data-value", "driver");
  });

  it("goes back to the previous role when the change is refused", async () => {
    handleRoleChange.mockResolvedValue(false);
    renderCard("admin", "client");
    await act(async () => {
      pickRole("driver");
    });
    expect(screen.getByTestId("role-select")).toHaveAttribute("data-value", "client");
  });
});

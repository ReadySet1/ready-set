import React from "react";
import { render, screen } from "@testing-library/react";
import NewUserClient from "../NewUserClient";

const mockUseUser = jest.fn();

jest.mock("@/contexts/UserContext", () => ({
  useUser: () => mockUseUser(),
}));

jest.mock("../ui/registration-form", () => ({
  __esModule: true,
  default: () => <div data-testid="registration-form" />,
}));

const renderAs = (userRole: string | null, isLoading = false) => {
  mockUseUser.mockReturnValue({ userRole, isLoading });
  return render(<NewUserClient />);
};

describe("NewUserClient account type copy", () => {
  beforeEach(() => {
    mockUseUser.mockReset();
  });

  it("mentions only driver accounts to a helpdesk user", () => {
    renderAs("helpdesk");
    expect(screen.getAllByText("Driver Account").length).toBeGreaterThan(0);
    expect(screen.queryByText("Helpdesk Account")).not.toBeInTheDocument();
    expect(screen.queryByText(/helpdesk/i)).not.toBeInTheDocument();
    expect(screen.getByText("Register a new driver")).toBeInTheDocument();
  });

  it("mentions driver and helpdesk accounts to an admin", () => {
    renderAs("admin");
    expect(screen.getAllByText("Driver Account").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Helpdesk Account").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Register a new driver or helpdesk staff member"),
    ).toBeInTheDocument();
  });

  it("names no account type while the role is unknown", () => {
    renderAs(null, true);
    expect(screen.queryByText("Driver Account")).not.toBeInTheDocument();
    expect(screen.queryByText("Helpdesk Account")).not.toBeInTheDocument();
    expect(screen.getByText("Register a new user")).toBeInTheDocument();
  });
});

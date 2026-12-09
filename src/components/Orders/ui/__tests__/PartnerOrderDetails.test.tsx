import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import PartnerOrderDetails, { hasPartnerOrderDetails } from "../PartnerOrderDetails";

const SOURCE_URL = "https://files.catercow.com/manifests/362704.pdf";
const STORED_URL = "https://supabase.example/sign/manifest.pdf?token=t";

describe("PartnerOrderDetails", () => {
  it("shows the check-in, the manifest lines and our stored manifest copy", () => {
    render(
      <PartnerOrderDetails
        driverCheckInCode="CC-4821"
        driverCheckInPhone="4155550199"
        partnerItems={[
          { quantity: 2, name: "Carnitas tray" },
          { quantity: 1, name: "Chips & salsa" },
        ]}
        manifestUrl={SOURCE_URL}
        storedManifestUrl={STORED_URL}
      />,
    );

    expect(screen.getByText("CC-4821")).toBeInTheDocument();
    expect(screen.getByText("(415) 555-0199")).toBeInTheDocument();
    expect(screen.getByText("Manifest items (2 lines)")).toBeInTheDocument();
    expect(screen.getByText("Carnitas tray")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open manifest/i })).toHaveAttribute("href", STORED_URL);
    expect(screen.queryByRole("link", { name: /open partner manifest/i })).not.toBeInTheDocument();
  });

  it("falls back to the partner's link while our copy is missing", () => {
    render(<PartnerOrderDetails manifestUrl={SOURCE_URL} storedManifestUrl={null} />);

    expect(screen.getByText("Stored copy unavailable.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open partner manifest (PDF)" })).toHaveAttribute("href", SOURCE_URL);
  });

  it("ignores malformed item lines", () => {
    render(
      <PartnerOrderDetails partnerItems={[{ quantity: "2", name: "Bad" }, { quantity: 3, name: "Good" }]} />,
    );

    expect(screen.getByText("Good")).toBeInTheDocument();
    expect(screen.queryByText("Bad")).not.toBeInTheDocument();
  });
});

describe("hasPartnerOrderDetails", () => {
  it("is false for an order without partner fields", () => {
    expect(hasPartnerOrderDetails({ partnerItems: null, manifestUrl: null })).toBe(false);
  });

  it("is true once any partner field is present", () => {
    expect(hasPartnerOrderDetails({ manifestUrl: SOURCE_URL })).toBe(true);
    expect(hasPartnerOrderDetails({ partnerItems: [{ quantity: 1, name: "Tray" }] })).toBe(true);
  });
});

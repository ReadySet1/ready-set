import React, { createContext, useContext, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { SessionTimeoutWarning } from "../SessionTimeoutWarning";

/**
 * Regression tests for the "Maximum update depth exceeded" (React error #185)
 * loop that fired when a tab sat idle past session expiry.
 *
 * The fake provider below mirrors the two properties of the real UserProvider
 * that matter here: `logout` is a plain function recreated on every render,
 * and it sets provider state synchronously before its first await.
 */

interface FakeUserContextValue {
  authState: { user: { id: string } | null; sessionExpiresAt: number | null };
  refreshToken: () => Promise<void>;
  logout: () => Promise<void>;
}

const FakeUserContext = createContext<FakeUserContextValue | null>(null);

jest.mock("@/contexts/UserContext", () => ({
  useUser: () => {
    const value = useContext(FakeUserContext);
    if (!value) throw new Error("FakeUserProvider missing");
    return value;
  },
}));

const LOOP_SAFETY_LIMIT = 200;
const logoutSpy = jest.fn();
const refreshTokenSpy = jest.fn();

function FakeUserProvider({
  sessionExpiresAt,
  children,
}: {
  sessionExpiresAt: number;
  children: React.ReactNode;
}) {
  const [, setProgress] = useState({ step: "idle" });

  // Recreated every render, like the real one. The sign-out never settles, so
  // the user stays set and the session stays expired (the stuck-tab case).
  const logout = async () => {
    logoutSpy();
    // Safety valve: if the component loops, stop feeding it re-renders so the
    // test fails on its assertion instead of hanging the Jest worker.
    if (logoutSpy.mock.calls.length > LOOP_SAFETY_LIMIT) return;
    setProgress({ step: "authenticating" });
    await new Promise<void>(() => {});
  };

  const refreshToken = async () => {
    refreshTokenSpy();
  };

  return (
    <FakeUserContext.Provider
      value={{
        authState: { user: { id: "user-1" }, sessionExpiresAt },
        refreshToken,
        logout,
      }}
    >
      {children}
    </FakeUserContext.Provider>
  );
}

const NOW = new Date("2026-12-03T10:00:00.000Z").getTime();

function maxDepthErrors(spy: jest.SpyInstance): unknown[][] {
  return spy.mock.calls.filter((args) =>
    args.some((arg) => String(arg).includes("Maximum update depth")),
  );
}

describe("SessionTimeoutWarning", () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    logoutSpy.mockClear();
    refreshTokenSpy.mockClear();
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    jest.useRealTimers();
  });

  it("logs out exactly once when the session is already expired", async () => {
    await act(async () => {
      render(
        <FakeUserProvider sessionExpiresAt={NOW - 60_000}>
          <SessionTimeoutWarning warningTime={2} />
        </FakeUserProvider>,
      );
    });

    // Let the 1s expiry check tick several more times while sign-out is stuck.
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });

    expect(maxDepthErrors(consoleErrorSpy)).toHaveLength(0);
    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });

  it("logs out exactly once when the countdown runs out with the dialog open", async () => {
    await act(async () => {
      render(
        <FakeUserProvider sessionExpiresAt={NOW + 3_000}>
          <SessionTimeoutWarning warningTime={2} />
        </FakeUserProvider>,
      );
    });

    expect(screen.getByText("Session Timeout Warning")).toBeInTheDocument();
    expect(screen.getByText("0:03")).toBeInTheDocument();
    expect(logoutSpy).not.toHaveBeenCalled();

    for (let i = 0; i < 8; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
    }

    expect(maxDepthErrors(consoleErrorSpy)).toHaveLength(0);
    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });

  it("shows the countdown inside the warning window and extends the session", async () => {
    await act(async () => {
      render(
        <FakeUserProvider sessionExpiresAt={NOW + 90_000}>
          <SessionTimeoutWarning warningTime={2} />
        </FakeUserProvider>,
      );
    });

    expect(screen.getByText("1:30")).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(1_000);
    });
    // The component runs two overlapping 1s timers, so the exact second shown
    // can be 1:29 or 1:28; assert only that the countdown moved.
    expect(screen.queryByText("1:30")).not.toBeInTheDocument();
    expect(screen.getByText(/^1:2[89]$/)).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /extend session/i }));
    });

    expect(refreshTokenSpy).toHaveBeenCalledTimes(1);
    expect(logoutSpy).not.toHaveBeenCalled();
  });

  it("stays hidden while the session is outside the warning window", async () => {
    await act(async () => {
      render(
        <FakeUserProvider sessionExpiresAt={NOW + 10 * 60_000}>
          <SessionTimeoutWarning warningTime={2} />
        </FakeUserProvider>,
      );
    });

    expect(
      screen.queryByText("Session Timeout Warning"),
    ).not.toBeInTheDocument();
    expect(logoutSpy).not.toHaveBeenCalled();
  });
});

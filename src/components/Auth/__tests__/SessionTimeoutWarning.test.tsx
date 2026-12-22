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

// The component confirms an expiry with Supabase before signing out. Each test
// decides what Supabase answers; the default is "there is no session".
const getSessionMock = jest.fn();

jest.mock("@/utils/supabase/client", () => ({
  createClient: () => ({ auth: { getSession: getSessionMock } }),
}));

const NO_SESSION = { data: { session: null }, error: null };

function sessionExpiringAt(expiresAtMs: number) {
  return {
    data: {
      session: {
        access_token: "access-token",
        refresh_token: "refresh-token",
        expires_at: Math.floor(expiresAtMs / 1000),
        user: { id: "user-1" },
      },
    },
    error: null,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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
    getSessionMock.mockReset();
    getSessionMock.mockResolvedValue(NO_SESSION);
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

  describe("expiry confirmed with Supabase before signing out", () => {
    const renderExpired = async () => {
      let view!: ReturnType<typeof render>;
      await act(async () => {
        view = render(
          <FakeUserProvider sessionExpiresAt={NOW - 60_000}>
            <SessionTimeoutWarning warningTime={2} />
          </FakeUserProvider>,
        );
      });
      return view;
    };

    const tick = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    };

    it("keeps the user signed in when Supabase still has a valid session", async () => {
      // Tab woke up with a stale expiry; the refresh already produced a
      // session that is good for another hour.
      getSessionMock.mockResolvedValue(sessionExpiringAt(NOW + 60 * 60_000));

      await renderExpired();
      await tick(10_000);

      expect(logoutSpy).not.toHaveBeenCalled();
    });

    it("signs out exactly once when Supabase reports no session", async () => {
      getSessionMock.mockResolvedValue(NO_SESSION);

      await renderExpired();
      expect(logoutSpy).toHaveBeenCalledTimes(1);

      await tick(10_000);
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });

    it("signs out when the session Supabase returns is itself expired", async () => {
      getSessionMock.mockResolvedValue(sessionExpiringAt(NOW - 30_000));

      await renderExpired();
      await tick(5_000);

      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });

    it("signs out when Supabase answers with an auth error", async () => {
      const authError = Object.assign(new Error("Invalid Refresh Token"), {
        __isAuthError: true,
        name: "AuthApiError",
        status: 400,
      });
      getSessionMock.mockResolvedValue({
        data: { session: null },
        error: authError,
      });

      await renderExpired();
      await tick(5_000);

      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });

    it("does not sign out when the session lookup fails on the network", async () => {
      getSessionMock.mockRejectedValue(new TypeError("Failed to fetch"));

      await renderExpired();
      expect(logoutSpy).not.toHaveBeenCalled();

      await tick(1_000);
      expect(logoutSpy).not.toHaveBeenCalled();
    });

    it("does not sign out when Supabase reports a retryable network error", async () => {
      // What getSession() resolves with when its own refresh cannot reach the
      // server (offline on wake): no session, but nothing was invalidated.
      const offline = Object.assign(new Error("Failed to fetch"), {
        __isAuthError: true,
        name: "AuthRetryableFetchError",
        status: 0,
      });
      getSessionMock.mockResolvedValue({
        data: { session: null },
        error: offline,
      });

      await renderExpired();
      await tick(10_000);

      expect(logoutSpy).not.toHaveBeenCalled();
    });

    it("recovers after a network failure: signs out once Supabase reports no session", async () => {
      getSessionMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      getSessionMock.mockResolvedValue(NO_SESSION);

      await renderExpired();
      expect(logoutSpy).not.toHaveBeenCalled();

      await tick(30_000);
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });

    it("asks Supabase once while a lookup is still pending", async () => {
      const pending = deferred<typeof NO_SESSION>();
      getSessionMock.mockReturnValue(pending.promise);

      await renderExpired();
      await tick(5_000);

      expect(getSessionMock).toHaveBeenCalledTimes(1);
      expect(logoutSpy).not.toHaveBeenCalled();

      await act(async () => {
        pending.resolve(NO_SESSION);
      });
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });

    it("does not sign out when it unmounts while the lookup is pending", async () => {
      const pending = deferred<typeof NO_SESSION>();
      getSessionMock.mockReturnValue(pending.promise);

      const view = await renderExpired();
      view.unmount();

      await act(async () => {
        pending.resolve(NO_SESSION);
      });
      await tick(5_000);

      expect(logoutSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    it("confirms with Supabase when the countdown runs out with the dialog open", async () => {
      getSessionMock.mockResolvedValue(sessionExpiringAt(NOW + 60 * 60_000));

      await act(async () => {
        render(
          <FakeUserProvider sessionExpiresAt={NOW + 3_000}>
            <SessionTimeoutWarning warningTime={2} />
          </FakeUserProvider>,
        );
      });
      expect(screen.getByText("Session Timeout Warning")).toBeInTheDocument();

      for (let i = 0; i < 8; i++) {
        await tick(1_000);
      }

      expect(logoutSpy).not.toHaveBeenCalled();
      expect(
        screen.queryByText("Session Timeout Warning"),
      ).not.toBeInTheDocument();
    });
  });
});

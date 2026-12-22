// src/components/auth/SessionTimeoutWarning.tsx
"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { isAuthError, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { useUser } from "@/contexts/UserContext";
import { createClient } from "@/utils/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Clock, AlertTriangle, RefreshCw } from "lucide-react";

interface SessionTimeoutWarningProps {
  warningTime?: number; // minutes before expiry to show warning
  onExtend?: () => Promise<void>;
  onLogout?: () => Promise<void>;
}

// After a lookup that could not reach Supabase (offline on wake), wait this
// long before asking again instead of retrying on every 1s tick.
const VERIFY_RETRY_DELAY_MS = 5_000;

type ExpiryVerdict =
  | { kind: "expired" }
  | { kind: "valid"; validUntil: number }
  | { kind: "unknown" };

/**
 * Ask Supabase whether the session is really gone.
 *
 * `getSession()` is used on purpose instead of the context's `refreshToken()`
 * (which forces `refreshSession()`): it runs under the auth lock, so it waits
 * for a refresh that is already in flight, and when the stored token is expired
 * it joins that same refresh instead of starting a competing one.
 *
 * Only a positive answer counts as "expired": no session, a session that is
 * itself expired, or a non-retryable auth error. Anything else (network
 * failure, lock timeout) is "unknown" and never signs the user out.
 */
async function verifySessionExpiry(): Promise<ExpiryVerdict> {
  try {
    const { data, error } = await createClient().auth.getSession();

    if (error) {
      return isAuthError(error) && !isAuthRetryableFetchError(error)
        ? { kind: "expired" }
        : { kind: "unknown" };
    }

    const session = data.session;
    if (!session) return { kind: "expired" };

    // Supabase always sets expires_at; without it there is nothing to expire.
    const validUntil = session.expires_at
      ? session.expires_at * 1000
      : Number.POSITIVE_INFINITY;

    return validUntil > Date.now()
      ? { kind: "valid", validUntil }
      : { kind: "expired" };
  } catch {
    return { kind: "unknown" };
  }
}

// Stable handlers so the Dialog does not receive new functions every render.
const ignoreOpenChange = () => {};
const preventOutsideDismiss = (e: Event) => e.preventDefault();

export function SessionTimeoutWarning({
  warningTime = 5,
  onExtend,
  onLogout,
}: SessionTimeoutWarningProps) {
  const { authState, refreshToken, logout } = useUser();
  const [isVisible, setIsVisible] = useState(false);
  const [timeRemaining, setTimeRemaining] = useState(0);
  const [isExtending, setIsExtending] = useState(false);

  // `logout` from UserContext is recreated on every provider render and sets
  // provider state synchronously. Reading it through a ref keeps handleLogout
  // stable, so the expiry effects below do not re-run (and log out again) on
  // every provider render.
  const logoutHandlersRef = useRef({ onLogout, logout });
  useEffect(() => {
    logoutHandlersRef.current = { onLogout, logout };
  });

  // The sessionExpiresAt value we already auto-logged-out for.
  const autoLogoutFiredForRef = useRef<number | null>(null);

  const handleLogout = useCallback(async () => {
    try {
      const handlers = logoutHandlersRef.current;
      if (handlers.onLogout) {
        await handlers.onLogout();
      } else {
        await handlers.logout();
      }
      setIsVisible(false);
    } catch (error) {
      console.error("Failed to logout:", error);
    }
  }, []);

  // Latest auth values, readable after an await without re-running effects.
  const latestAuthRef = useRef({
    expiresAt: authState.sessionExpiresAt,
    hasUser: Boolean(authState.user),
  });
  useEffect(() => {
    latestAuthRef.current = {
      expiresAt: authState.sessionExpiresAt,
      hasUser: Boolean(authState.user),
    };
  });

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Expiry verification state: one lookup at a time, a pause after a failed
  // one, and the stale expiry Supabase already vouched for (and until when).
  const isVerifyingRef = useRef(false);
  const retryNotBeforeRef = useRef(0);
  const confirmedValidRef = useRef<{
    staleExpiresAt: number;
    validUntil: number;
  } | null>(null);

  // Automatic logout at expiry: at most once per sessionExpiresAt value, and
  // only after Supabase confirms there is no valid session. The stored expiry
  // can be stale when a tab wakes from sleep while a token refresh is still in
  // flight; signing out on it alone drops a perfectly refreshable session.
  const autoLogout = useCallback(
    async (expiresAt: number) => {
      if (autoLogoutFiredForRef.current === expiresAt) return;
      if (isVerifyingRef.current) return;

      const now = Date.now();
      if (now < retryNotBeforeRef.current) return;

      const confirmed = confirmedValidRef.current;
      if (
        confirmed &&
        confirmed.staleExpiresAt === expiresAt &&
        now < confirmed.validUntil
      ) {
        return;
      }

      isVerifyingRef.current = true;
      const verdict = await verifySessionExpiry();
      isVerifyingRef.current = false;

      if (!isMountedRef.current) return;

      // The refresh landed (or the user signed out) while we were asking: the
      // answer is about a state that no longer exists; the next tick re-checks.
      const latest = latestAuthRef.current;
      if (!latest.hasUser || latest.expiresAt !== expiresAt) return;

      if (verdict.kind === "unknown") {
        retryNotBeforeRef.current = Date.now() + VERIFY_RETRY_DELAY_MS;
        return;
      }

      if (verdict.kind === "valid") {
        // The context exposes no setter for sessionExpiresAt (it is updated by
        // its own TOKEN_REFRESHED listener), so remember the verdict and hide
        // the dialog until the stored value catches up.
        confirmedValidRef.current = {
          staleExpiresAt: expiresAt,
          validUntil: verdict.validUntil,
        };
        setIsVisible(false);
        return;
      }

      autoLogoutFiredForRef.current = expiresAt;
      handleLogout();
    },
    [handleLogout],
  );

  useEffect(() => {
    if (!authState.sessionExpiresAt || !authState.user) return;

    const checkSession = () => {
      const now = Date.now();
      const expiresAt = authState.sessionExpiresAt!;
      const timeUntilExpiry = expiresAt - now;
      const warningThreshold = warningTime * 60 * 1000; // Convert to milliseconds

      if (timeUntilExpiry <= warningThreshold && timeUntilExpiry > 0) {
        setIsVisible(true);
        setTimeRemaining(Math.ceil(timeUntilExpiry / 1000));
      } else if (timeUntilExpiry <= 0) {
        // Session expired, trigger logout
        autoLogout(expiresAt);
      } else {
        setIsVisible(false);
      }
    };

    // Check immediately
    checkSession();

    // Set up interval to check every second
    const interval = setInterval(checkSession, 1000);

    return () => clearInterval(interval);
  }, [authState.sessionExpiresAt, authState.user, warningTime, autoLogout]);

  useEffect(() => {
    if (!isVisible || timeRemaining <= 0) return;

    const countdown = setInterval(() => {
      setTimeRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => clearInterval(countdown);
  }, [isVisible, timeRemaining]);

  // Time's up while the warning is showing: trigger logout. Done in an effect
  // rather than inside the state updater above, which must stay side-effect free.
  useEffect(() => {
    if (!isVisible || timeRemaining > 0) return;
    if (!authState.sessionExpiresAt || !authState.user) return;
    autoLogout(authState.sessionExpiresAt);
  }, [
    isVisible,
    timeRemaining,
    authState.sessionExpiresAt,
    authState.user,
    autoLogout,
  ]);

  const handleExtend = async () => {
    setIsExtending(true);
    try {
      if (onExtend) {
        await onExtend();
      } else {
        await refreshToken();
      }
      setIsVisible(false);
    } catch (error) {
      console.error("Failed to extend session:", error);
    } finally {
      setIsExtending(false);
    }
  };

  const formatTime = (seconds: number): string => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
  };

  const getProgressValue = (): number => {
    const totalTime = warningTime * 60; // Convert to seconds
    return ((totalTime - timeRemaining) / totalTime) * 100;
  };

  if (!isVisible) return null;

  return (
    <Dialog open={isVisible} onOpenChange={ignoreOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        onPointerDownOutside={preventOutsideDismiss}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-orange-500" />
            Session Timeout Warning
          </DialogTitle>
          <DialogDescription>
            Your session will expire soon. Would you like to extend your
            session?
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-center">
            <div className="text-center">
              <div className="font-mono text-3xl font-bold text-orange-600">
                {formatTime(timeRemaining)}
              </div>
              <div className="text-muted-foreground text-sm">
                Time remaining
              </div>
            </div>
          </div>

          <Progress value={getProgressValue()} className="w-full" />

          <div className="rounded-lg border border-orange-200 bg-orange-50 p-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-orange-500" />
              <div className="text-sm text-orange-700">
                <p className="font-medium">Session Security Notice</p>
                <p className="mt-1">
                  For your security, sessions automatically expire after a
                  period of inactivity. Extending your session will keep you
                  logged in without interruption.
                </p>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={handleLogout}
            disabled={isExtending}
          >
            Sign Out Now
          </Button>
          <Button
            onClick={handleExtend}
            disabled={isExtending}
            className="gap-2"
          >
            {isExtending ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                Extending...
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" />
                Extend Session
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

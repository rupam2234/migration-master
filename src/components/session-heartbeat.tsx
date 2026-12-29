"use client";

import { useEffect } from "react";

/**
 * Keeps the merchant's session alive while they are actively using the tool.
 *
 * Calls the session-refresh endpoint every 10 minutes while the tab is
 * visible, and immediately when the tab becomes visible again. Combined with
 * the server-side sliding TTL in getCurrentUser(), this means a user who
 * keeps working stays logged in indefinitely — only true inactivity (no
 * requests for 60 minutes) logs them out.
 */
export function SessionHeartbeat() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    const REFRESH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        await fetch("/api/db/user/session/refresh", { method: "POST" });
      } catch {
        // Silent failure — the session will still expire naturally if Redis
        // or the network is down. No UX interruption.
      }
    };

    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return null;
}
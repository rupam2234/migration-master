"use client";

import { useEffect } from "react";

/**
 * No longer actively refreshes the session.
 *
 * The session TTL is 60 minutes server-side. If a user stays active,
 * the last request extends the TTL. No need for periodic refreshes.
 *
 * This eliminates unnecessary Redis hits and network traffic.
 */
export function SessionHeartbeat() {
  useEffect(() => {
    // No-op: Session refresh is handled server-side by the 60-minute TTL.
    // Active requests automatically extend the session.
    // Inactive sessions expire naturally after 60 minutes.
  }, []);

  return null;
}
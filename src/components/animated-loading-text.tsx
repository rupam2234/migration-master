"use client";

import { useEffect, useState } from "react";

/**
 * Renders `text` with an animated dot suffix while `loading` is true:
 *   "Signing in" → "Signing in." → "Signing in.." → "Signing in..." → repeat
 *
 * Falls back to plain `text` when not loading.
 */
export function AnimatedLoadingText({
  text,
  loading,
}: {
  text: string;
  loading: boolean;
}) {
  const [dots, setDots] = useState(0);

  useEffect(() => {
    if (!loading) {
      setDots(0);
      return;
    }
    const timer = setInterval(() => {
      setDots((d) => (d + 1) % 4);
    }, 400);
    return () => clearInterval(timer);
  }, [loading]);

  if (!loading) return <span>{text}</span>;

  const dotStr = ".".repeat(dots);
  return <span>{`${text}${dotStr}`}</span>;
}

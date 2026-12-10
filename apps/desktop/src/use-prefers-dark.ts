// use-prefers-dark.ts — the OS light/dark setting (prefers-color-scheme), live.
// `set theme = system` paints from it; the subscription is one matchMedia
// listener, and a change re-applies the theme vars with no editor remount.
import { useSyncExternalStore } from "react";

const QUERY = "(prefers-color-scheme: dark)";

const query = (): MediaQueryList | null =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(QUERY)
    : null;

/** The OS setting right now (false where matchMedia is missing). */
export const prefersDark = (): boolean => query()?.matches ?? false;

function subscribe(onChange: () => void): () => void {
  const mq = query();
  if (!mq) return () => {};
  // Safari before 14 has only the deprecated addListener.
  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }
  mq.addListener(onChange);
  return () => mq.removeListener(onChange);
}

export function usePrefersDark(): boolean {
  return useSyncExternalStore(subscribe, prefersDark, () => false);
}

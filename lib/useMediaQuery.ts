"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Must stay identical to the `desktop` variant in app/globals.css, so the CSS
 * layout and the JS page-size arithmetic can never disagree about which one
 * they are in. Written in rem because that is what the CSS uses: inside a media
 * query `rem` resolves against the browser's initial font size, so a user who
 * has enlarged it moves both thresholds together.
 */
export const DESKTOP_QUERY = "(min-width: 48rem) and (min-height: 600px)";

/**
 * Subscribes to a media query.
 *
 * `useSyncExternalStore` rather than state plus an effect: the server snapshot
 * is explicit, and a component that mounts after hydration - which is every
 * consumer here, since the editor only exists once a file has been read - gets
 * the true value on its first render rather than a frame of the wrong one.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );

  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    // Server and first paint: mobile-first, matching the base class layer.
    () => false,
  );
}

"use client";
import { useEffect, useEffectEvent, useTransition } from "react";

/** Dev only: when an architecture file changes, reload the model and redraw the page in place. */
export function DevReload({ reloadAction }: { reloadAction: () => Promise<void> }) {
  const [, start] = useTransition();
  // Not a dependency of the effect: the prop is a new reference after every server action, and a stream that
  // closes and opens again misses the changes made in between.
  const changed = useEffectEvent(() => start(() => reloadAction()));
  useEffect(() => {
    const source = new EventSource("/api/dev/watch");
    source.onmessage = () => changed();
    return () => source.close();
  }, []);
  return null;
}

"use client";
import { useSyncExternalStore } from "react";

/**
 * The selected node lives in the URL hash (`…/feature/enroll#process:lookup`), so every selection is a
 * shareable link. Selecting uses history.replaceState: no navigation, no route re-render, no history spam.
 */
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("hashchange", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("hashchange", cb);
  };
}

const read = () => decodeURIComponent(window.location.hash.slice(1));

/** The current hash, without "#". Empty on the server. */
export function useHash(): string {
  return useSyncExternalStore(subscribe, read, () => "");
}

/** Selects a node (or clears the selection) by rewriting the hash in place. */
export function setHash(id: string | null) {
  const url = `${window.location.pathname}${window.location.search}${id ? `#${id}` : ""}`;
  window.history.replaceState(window.history.state, "", url);
  listeners.forEach((l) => l());
}

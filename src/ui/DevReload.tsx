"use client";
import { useEffect, useTransition } from "react";
import { reloadArchitecture } from "@/app/actions";

/** Dev only: when an architecture file changes, reload the model and redraw the page in place. */
export function DevReload() {
  const [, start] = useTransition();
  useEffect(() => {
    const source = new EventSource("/api/dev/watch");
    source.onmessage = () => start(() => reloadArchitecture());
    return () => source.close();
  }, []);
  return null;
}

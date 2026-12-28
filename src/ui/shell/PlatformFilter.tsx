"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { create } from "zustand";
import { homeUrl, type HomeFilter } from "@/core/home-filter";
import type { PageView } from "@/core/page";
import { cx } from "../cx";
import { UiIcon } from "../icons";

/** Each choice loads its own page, which draws the picker anew: this keeps the list open and the keyboard where it was. */
const useMenu = create<{ open: boolean; focus: string | null }>(() => ({ open: false, focus: null }));

/** The landing page's platform picker. The choice is in the URL, so Back undoes it and the view can be shared. */
export function PlatformFilter({ options, current }: NonNullable<PageView["filter"]>) {
  const { open, focus } = useMenu();
  const router = useRouter();
  const [pending, start] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picked = current?.platforms ?? [];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && useMenu.setState({ open: false, focus: null });
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      useMenu.setState({ open: false, focus: null });
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const go = (next: HomeFilter | null, from: string) => {
    useMenu.setState({ focus: from });
    start(() => router.push(homeUrl(next)));
  };
  const toggle = (id: string) => go({ platforms: picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id], only: !!current?.only }, id);
  const names = options.filter((o) => picked.includes(o.id)).map((o) => o.name);
  const label = !names.length ? "All platforms" : names.length <= 2 ? names.join(", ") : `${names.length} platforms`;

  return (
    <div className="pf" ref={root} aria-busy={pending}>
      <button ref={button} type="button" className={cx("tb", !!names.length && "on")} aria-expanded={open} aria-controls="platform-filter" title="Show only some platforms, with their services" onClick={() => useMenu.setState({ open: !open, focus: null })}>
        <span className="pfl">Show: {label}</span> <UiIcon name="chevron" />
      </button>
      {open && (
        <div className="pfm" id="platform-filter" role="group" aria-label="Platforms to show">
          {options.map((o) => (
            <label key={o.id}>
              <input type="checkbox" checked={picked.includes(o.id)} disabled={pending} autoFocus={focus === o.id} onChange={() => toggle(o.id)} />
              {o.name}
            </label>
          ))}
          <hr />
          <label className={cx(!current && "off")}>
            <input type="checkbox" checked={!!current?.only} disabled={!current || pending} autoFocus={focus === "only"} onChange={() => current && go({ ...current, only: !current.only }, "only")} />
            Hide connected platforms
          </label>
          <button type="button" className="btn sm" disabled={!current || pending} onClick={() => go(null, "all")}>Show all platforms</button>
        </div>
      )}
    </div>
  );
}

"use client";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { HomeFilter } from "@/core/home-filter";
import type { PageView } from "@/core/page";
import { cx } from "../cx";
import { UiIcon } from "../icons";

/** Whether the picker is open. Kept outside the component so a choice that redraws the page does not close it. */
const useMenu = create<{ open: boolean }>(() => ({ open: false }));

/**
 * The landing page's platform picker. A choice swaps the page in place (see <Explorer>) and writes the choice to the URL,
 * so Back undoes it and the view can be shared. Nothing is disabled while it loads: a disabled control loses focus.
 */
export function PlatformFilter({ options, current, onChange, busy }: NonNullable<PageView["filter"]> & { onChange: (next: HomeFilter | null) => void; busy: boolean }) {
  const { open } = useMenu();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picked = current?.platforms ?? [];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && useMenu.setState({ open: false });
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      useMenu.setState({ open: false });
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const toggle = (id: string) => onChange({ platforms: picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id], only: !!current?.only });
  const names = options.filter((o) => picked.includes(o.id)).map((o) => o.name);
  const label = !names.length ? "All platforms" : names.length <= 2 ? names.join(", ") : `${names.length} platforms`;

  return (
    <div className="pf" ref={root} aria-busy={busy}>
      <button ref={button} type="button" className={cx("tb", !!names.length && "on")} aria-expanded={open} aria-controls="platform-filter" title="Show only some platforms, with their services" onClick={() => useMenu.setState({ open: !open })}>
        <span className="pfl">Show: {label}</span> <UiIcon name="chevron" />
      </button>
      {open && (
        <div className="pfm" id="platform-filter" role="group" aria-label="Platforms to show">
          {options.map((o) => (
            <label key={o.id}>
              <input type="checkbox" checked={picked.includes(o.id)} onChange={() => toggle(o.id)} />
              {o.name}
            </label>
          ))}
          <hr />
          <label className={cx(!current && "off")}>
            <input type="checkbox" checked={!!current?.only} disabled={!current} onChange={() => current && onChange({ ...current, only: !current.only })} />
            Hide connected platforms
          </label>
          <button type="button" className="btn sm" disabled={!current} onClick={() => onChange(null)}>Show all platforms</button>
        </div>
      )}
    </div>
  );
}

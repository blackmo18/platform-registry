"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { KINDS } from "@/core/kinds";
import type { SearchEntry } from "@/core/search";
import { KindIcon } from "../icons";
import { setHash } from "../state/hash";

const MAX = 40;

/** ⌘K / Ctrl+K: find any platform, service, feature, step, function or resource and jump to it. */
export function SearchPalette({ index, open, onClose }: { index: SearchEntry[]; open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const router = useRouter();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (words.length ? index.filter((e) => words.every((w) => `${e.label} ${e.sub} ${e.code ?? ""}`.toLowerCase().includes(w))) : index.filter((e) => !e.href.includes("#"))).slice(0, MAX);

  const go = (e: SearchEntry | undefined) => {
    if (!e) return;
    onClose();
    setQ("");
    const [path, hash] = e.href.split("#");
    // A filtered landing page may not have the box: open the whole landscape instead.
    if (path === pathname && !window.location.search) setHash(hash ?? null);
    else router.push(e.href);
  };

  return (
    <dialog ref={dialog} className="palette" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()} aria-label="Search">
      <input
        autoFocus
        value={q}
        placeholder="Search platforms, services, features, steps, functions, files…"
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          }
          if (e.key === "Enter") go(hits[active]);
        }}
        aria-controls="search-results"
      />
      <ul id="search-results" role="listbox">
        {hits.map((e, i) => (
          <li key={e.href + e.label} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => go(e)} style={{ "--k": `var(${KINDS[e.variant].color})` } as React.CSSProperties}>
            <KindIcon variant={e.variant} />
            <span className="pl">{e.essential && "★ "}{e.label}</span>
            <span className="ps">{e.sub}{e.code && words.some((w) => !`${e.label} ${e.sub}`.toLowerCase().includes(w)) && ` · ${e.code}`}</span>
          </li>
        ))}
        {!hits.length && <li className="mute">Nothing matches “{q}”.</li>}
      </ul>
    </dialog>
  );
}

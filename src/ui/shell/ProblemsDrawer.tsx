"use client";
import { useEffect, useRef } from "react";
import type { Shell } from "@/core/search";
import { UiIcon } from "../icons";

const GROUPS = ["Missing files", "Invalid files", "Contracts", "Versions", "Consistency"] as const;

/** Every problem the loader found, grouped, each with its file:line and a fix hint. */
export function ProblemsDrawer({ problems, open, onClose }: { problems: Shell["problems"]; open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={dialog} className="drawer" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()} aria-label="Problems">
      <header>
        <h2>Problems</h2>
        <button type="button" className="sbtn" onClick={onClose} aria-label="Close">
          <UiIcon name="close" />
        </button>
      </header>
      {!problems.length && <p className="mute">No problems. Every file loaded and every reference resolved.</p>}
      {GROUPS.map((g) => {
        const list = problems.filter((p) => p.group === g);
        if (!list.length) return null;
        return (
          <section key={g}>
            <h3>{g} ({list.length})</h3>
            <ul className="probs">
              {list.map((p) => (
                <li key={p.text} className={p.severity}>
                  <code className="loc">{`architecture/${p.file}`.replace("architecture/../", "")}:{p.line}:{p.col}</code>
                  <span className="msg">{p.message}</span>
                  {p.hint && <span className="hint">{p.hint}</span>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </dialog>
  );
}

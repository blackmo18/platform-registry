import type { ReactNode } from "react";
import { cx } from "../cx";

/** Animated open/close: grid rows from 0fr to 1fr, so the height follows the content. */
export function Collapse({ open, className, children }: { open: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cx("clp", open && "o", className)} inert={!open}>
      <div className="clpi">{children}</div>
    </div>
  );
}

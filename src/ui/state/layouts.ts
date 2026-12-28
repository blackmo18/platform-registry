import { z } from "zod";
import type { Folds } from "@/core/layout/folds";
import { FoldsSchema, PinsSchema, SeenSchema, type Pins } from "@/core/layout/pins";

/**
 * The browser draft of a page's layout: pins, and what is folded or opened, kept in this browser until they are saved to the layouts
 * file. One localStorage key per page, so a drag re-serialises only its own page. Nothing is written
 * while a box is being dragged: the Canvas reports once, on drop, and writes are debounced after that.
 */
export interface Draft {
  pins: Pins;
  /** Cards folded or opened by hand, where that differs from how the page starts. */
  folds?: Folds;
  /** Every node id the page had when the draft was made (see `applyPins`). */
  seen: string[];
  /** Boxes at their automatic places (Re-arrange was pressed, or only folds changed). Save removes the saved file, unless there are folds to keep. */
  auto?: true;
  /** Fingerprint of the saved layout this draft started from; null when none was saved. */
  base: string | null;
}

const DraftSchema = z.strictObject({ pins: PinsSchema, folds: FoldsSchema.optional(), seen: SeenSchema, auto: z.literal(true).optional(), base: z.string().nullable() });

export const draftKey = (page: string) => `platform-registry-layout:${page}`;

/** A stored draft, or null when the text is missing or not a valid draft. */
export function parseDraft(text: string | null): Draft | null {
  if (!text) return null;
  try {
    const parsed = DraftSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Reads a page's draft straight from localStorage; null on the server or when storage is unavailable. */
export function readDraft(page: string): Draft | null {
  if (typeof window === "undefined") return null;
  try {
    return parseDraft(window.localStorage.getItem(draftKey(page)));
  } catch {
    return null;
  }
}

/**
 * Pins after a drop: the moved boxes' places laid over what was pinned before, keeping only ids the page
 * still has (`all`, with every fold open), so a folded branch keeps its pins and a removed box loses them.
 */
export function mergePins(before: Pins | null, snapshot: Pins, all: ReadonlySet<string>): Pins {
  const out: Pins = {};
  for (const [id, pin] of Object.entries({ ...before, ...snapshot })) if (all.has(id)) out[id] = pin;
  return out;
}

const WAIT = 300;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const pending = new Map<string, () => void>();
const idle = (fn: () => void) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 0));

/**
 * Keeps a page's draft in localStorage (null removes it). Several quick calls cost one write, made when
 * the browser is idle. `onError(true)` is called if the browser refuses (quota, private mode), `onError(false)` after a good write.
 */
export function scheduleDraftWrite(page: string, draft: Draft | null, onError: (failed: boolean) => void) {
  clearTimeout(timers.get(page));
  const write = () => {
    timers.delete(page);
    pending.delete(page);
    try {
      if (draft) window.localStorage.setItem(draftKey(page), JSON.stringify(draft));
      else window.localStorage.removeItem(draftKey(page));
      onError(false);
    } catch {
      onError(true);
    }
  };
  pending.set(page, write);
  timers.set(page, setTimeout(() => idle(() => pending.get(page) === write && write()), WAIT));
}

/** Writes a waiting draft now: used when the page is left, so a drop just before navigating is not lost. */
export function flushDraftWrite(page: string) {
  clearTimeout(timers.get(page));
  pending.get(page)?.();
}

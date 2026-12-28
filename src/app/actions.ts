"use server";
import { updateTag } from "next/cache";
import type { Folds } from "@/core/layout/folds";
import { FoldsSchema, MAX_PINS, PinsSchema, SeenSchema, fingerprintOfLayout, type Pins } from "@/core/layout/pins";
import { LAYOUTS_TAG, writeLayout } from "@/server/layouts";
import { layoutKeyOk } from "@/server/layout-files";
import { ARCHITECTURE_TAG, pageExists } from "@/server/registry";

/** Expires every cached read of the architecture and re-renders the calling page. Dev only. */
export async function reloadArchitecture() {
  if (process.env.NODE_ENV !== "development") return;
  updateTag(ARCHITECTURE_TAG);
}

/**
 * Makes a page's layout final: writes `layouts/<key>.json`, or deletes it when `pins` is null. Dev only,
 * like the architecture reload, since the file belongs in the repo. Returns the new fingerprint, so the
 * client can tell its draft started from this version; the page is not re-rendered.
 */
export async function saveLayout(key: string, pins: Pins | null, seen: string[], folds?: Folds): Promise<{ ok: true; fingerprint: string | null } | { ok: false; reason: string }> {
  if (process.env.NODE_ENV !== "development") return { ok: false, reason: "Saving needs npm run dev" };
  if (typeof key !== "string" || !layoutKeyOk(key)) return { ok: false, reason: "Not a valid page key" };
  if (!(await pageExists(key))) return { ok: false, reason: "No such page" };
  const parsed = pins === null ? null : PinsSchema.safeParse(pins);
  if (parsed && !parsed.success) return { ok: false, reason: `Invalid layout (at most ${MAX_PINS} boxes, finite numbers)` };
  const seenOk = SeenSchema.safeParse(seen);
  if (!seenOk.success) return { ok: false, reason: `Invalid layout (at most ${MAX_PINS} ids)` };
  const foldsOk = FoldsSchema.optional().safeParse(folds);
  if (!foldsOk.success) return { ok: false, reason: "Invalid layout (folds)" };
  const clean = parsed?.data ?? null;
  try {
    await writeLayout(key, clean, clean ? seenOk.data : undefined, foldsOk.data);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Could not write the layout" };
  }
  updateTag(LAYOUTS_TAG);
  return { ok: true, fingerprint: clean ? fingerprintOfLayout(clean, foldsOk.data) : null };
}

"use server";
import { updateTag } from "next/cache";
import type { Folds } from "@/core/layout/folds";
import { FoldsSchema, MAX_PINS, PinsSchema, SeenSchema, fingerprintOfLayout, type Pins } from "@/core/layout/pins";
import type { HomeFilter } from "@/core/home-filter";
import { LAYOUTS_TAG, readLayout, writeLayout } from "@/server/layouts";
import { layoutKeyOk } from "@/server/layout-files";
import { ARCHITECTURE_TAG, getPage, homeRoute, pageExists } from "@/server/registry";

/** Expires every cached read of the architecture and re-renders the calling page. Dev only. */
export async function reloadArchitecture() {
  if (process.env.NODE_ENV !== "development") return;
  updateTag(ARCHITECTURE_TAG);
}

/**
 * The landing page for a platform filter, read without a navigation: the browser swaps it in place, so the
 * diagram is not redrawn from nothing. Unknown platforms are left out, as in the URL. Null: no such page.
 */
export async function homeFilterView(filter: HomeFilter | null) {
  const asked = Array.isArray(filter?.platforms) ? filter.platforms.filter((p): p is string => typeof p === "string") : [];
  const page = await getPage(await homeRoute({ platforms: asked.join(","), only: filter?.only ? "1" : undefined }));
  if (!page) return null;
  return { page, layout: await readLayout(page.key) };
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

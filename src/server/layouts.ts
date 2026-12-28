import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import path from "node:path";
import type { Folds } from "@/core/layout/folds";
import { fingerprintOfLayout, type Pins } from "@/core/layout/pins";
import { readLayoutFile, writeLayoutFile } from "./layout-files";

/**
 * Saved layouts, one JSON file per page under `layouts/` (or LAYOUTS_DIR). Reads are cached under the
 * "layouts" tag, separate from "architecture", so a save never re-parses the YAML and a YAML change
 * never re-reads layouts. A database later only changes the inside of these two functions.
 */
export const LAYOUTS_TAG = "layouts";
const dir = process.env.LAYOUTS_DIR ? path.resolve(/* turbopackIgnore: true */ process.env.LAYOUTS_DIR) : path.join(process.cwd(), "layouts");

/** The saved pins and folds of a page, the ids it had then, and a fingerprint of the pins and folds; null when there is no valid file. */
export async function readLayout(key: string): Promise<{ pins: Pins; folds?: Folds; seen?: string[]; fingerprint: string } | null> {
  "use cache";
  cacheLife("max");
  cacheTag(LAYOUTS_TAG);
  const file = await readLayoutFile(dir, key);
  return file ? { ...file, fingerprint: fingerprintOfLayout(file.pins, file.folds) } : null;
}

/** Saves the pins and folds of a page; null deletes the file. The caller expires LAYOUTS_TAG. */
export const writeLayout = (key: string, pins: Pins | null, seen?: string[], folds?: Folds) => writeLayoutFile(dir, key, pins, seen, folds);
export { layoutKeyOk } from "./layout-files";

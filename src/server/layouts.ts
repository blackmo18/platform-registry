import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import path from "node:path";
import { fingerprintOfPins, type Pins } from "@/core/layout/pins";
import { readLayoutFile, writeLayoutFile } from "./layout-files";

/**
 * Saved layouts, one JSON file per page under `layouts/` (or LAYOUTS_DIR). Reads are cached under the
 * "layouts" tag, separate from "architecture", so a save never re-parses the YAML and a YAML change
 * never re-reads layouts. A database later only changes the inside of these two functions.
 */
export const LAYOUTS_TAG = "layouts";
const dir = process.env.LAYOUTS_DIR ? path.resolve(/* turbopackIgnore: true */ process.env.LAYOUTS_DIR) : path.join(process.cwd(), "layouts");

/** The saved pins of a page, the ids it had then, and a fingerprint of the pins; null when there is no valid file. */
export async function readLayout(key: string): Promise<{ pins: Pins; seen?: string[]; fingerprint: string } | null> {
  "use cache";
  cacheLife("max");
  cacheTag(LAYOUTS_TAG);
  const file = await readLayoutFile(dir, key);
  return file ? { ...file, fingerprint: fingerprintOfPins(file.pins) } : null;
}

/** Saves the pins of a page; null deletes the file. The caller expires LAYOUTS_TAG. */
export const writeLayout = (key: string, pins: Pins | null, seen?: string[]) => writeLayoutFile(dir, key, pins, seen);
export { layoutKeyOk } from "./layout-files";

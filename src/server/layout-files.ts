import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Folds } from "@/core/layout/folds";
import { LayoutSchema, type Pins } from "@/core/layout/pins";

/** Plain file helpers behind `layouts.ts`, without the Next cache, so they can be tested with a temp folder. */

/** A page key: `home` or an entity address of lower-case segments, so it cannot name a file outside the folder. */
const KEY = /^[a-z0-9-]+(\/[a-z0-9-]+|\/fn\/[a-z0-9-]+|\/lib\/[a-z0-9-]+)*$/;
export const layoutKeyOk = (key: string) => key === "home" || KEY.test(key);

/** The file for a key; throws for a bad key or one that resolves outside `dir` (belt and braces). */
export function layoutPath(dir: string, key: string) {
  if (!layoutKeyOk(key)) throw new Error(`Invalid layout key: ${key}`);
  const root = path.resolve(/* turbopackIgnore: true */ dir);
  const file = path.resolve(/* turbopackIgnore: true */ root, `${key}.json`);
  if (!file.startsWith(root + path.sep)) throw new Error(`Layout key escapes the layouts folder: ${key}`);
  return file;
}

/** The pins (and folds, and seen ids) in a page's file; null when the file is missing or invalid (invalid ones are reported). */
export async function readLayoutFile(dir: string, key: string): Promise<{ pins: Pins; folds?: Folds; seen?: string[] } | null> {
  let file: string;
  try {
    file = layoutPath(dir, key);
  } catch {
    return null;
  }
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return null;
  }
  try {
    const layout = LayoutSchema.parse(JSON.parse(text));
    if (layout.page !== key) throw new Error(`file is for page "${layout.page}"`);
    return { pins: layout.pins, ...(layout.folds ? { folds: layout.folds } : {}), ...(layout.seen ? { seen: layout.seen } : {}) };
  } catch (error) {
    console.warn(`Ignoring invalid layout ${file}:`, error instanceof Error ? error.message : error);
    return null;
  }
}

/** Writes pretty JSON with sorted keys, so a re-save of the same layout is a clean diff; null deletes the file. */
export async function writeLayoutFile(dir: string, key: string, pins: Pins | null, seen?: string[], folds?: Folds) {
  const file = layoutPath(dir, key);
  if (!pins) return rm(file, { force: true });
  const sorted = Object.fromEntries(Object.keys(pins).sort().map((id) => {
    const { x, y, w, h, parent } = pins[id];
    return [id, Object.fromEntries(Object.entries({ x, y, w, h, parent }).filter(([, v]) => v !== undefined))];
  }));
  const open = folds && Object.keys(folds).length ? { folds: Object.fromEntries(Object.entries(folds).sort(([a], [b]) => (a < b ? -1 : 1))) } : {};
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ version: 1, page: key, pins: sorted, ...open, ...(seen ? { seen: [...new Set(seen)].sort() } : {}) }, null, 2)}\n`);
}

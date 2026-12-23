import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ArchitectureLoader } from "@/core/model/load";

/**
 * The architecture the tests read: a frozen copy, so editing the real `architecture/` never breaks them.
 * Tests name its lines, steps and line numbers; change it only together with the tests that need it.
 */
export const FIXTURES = path.resolve(__dirname, "../fixtures");
export const SAMPLE = path.join(FIXTURES, "architecture");
/** The real one, which only has to be clean: see architecture.test.ts. */
export const REAL = path.resolve(__dirname, "../../architecture");

/** A throwaway copy of the sample architecture, changed by `edit`, then loaded. */
export async function loadVariant(edit: (dir: string) => Promise<void>) {
  const base = await mkdtemp(path.join(tmpdir(), "registry-"));
  const dir = path.join(base, "architecture");
  try {
    await cp(SAMPLE, dir, { recursive: true });
    await cp(path.join(FIXTURES, "code-map"), path.join(base, "code-map"), { recursive: true });
    await edit(dir);
    return (await new ArchitectureLoader(dir).load()).model;
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

/** Replaces text in a file of the copy; fails loudly if the text is not there. */
export async function replaceIn(dir: string, rel: string, from: string | RegExp, to: string) {
  const file = path.join(dir, rel);
  const s = await readFile(file, "utf8");
  if (s.search(typeof from === "string" ? from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : from) < 0) throw new Error(`"${from}" not found in ${rel}`);
  await writeFile(file, s.replace(from, to));
}

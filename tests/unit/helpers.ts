import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ArchitectureLoader } from "@/core/model/load";

/**
 * The architecture the tests read: a frozen copy, so editing the real `architecture/` never breaks them.
 * Tests name its lines, steps and line numbers; change it only together with the tests that need it.
 */
export const SAMPLE = path.resolve(__dirname, "../fixtures/architecture");
/** The real one, which only has to be clean: see architecture.test.ts. */
export const REAL = path.resolve(__dirname, "../../architecture");

/** A throwaway copy of the sample architecture, changed by `edit`, then loaded. */
export async function loadVariant(edit: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "registry-"));
  try {
    await cp(SAMPLE, dir, { recursive: true });
    await edit(dir);
    return (await new ArchitectureLoader(dir).load()).model;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Replaces text in a file of the copy; fails loudly if the text is not there. */
export async function replaceIn(dir: string, rel: string, from: string, to: string) {
  const file = path.join(dir, rel);
  const s = await readFile(file, "utf8");
  if (!s.includes(from)) throw new Error(`"${from}" not found in ${rel}`);
  await writeFile(file, s.replace(from, to));
}

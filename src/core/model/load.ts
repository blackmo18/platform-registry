import fg from "fast-glob";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { link } from "./link";
import { parseFile, type ParsedFile } from "./parse";
import type { Model } from "./types";

export interface LoadStats {
  files: number;
  parsed: string[];
  reused: number;
  removed: string[];
}

interface CacheEntry {
  mtimeMs: number;
  size: number;
  parsed: ParsedFile;
}

/**
 * Loads the architecture folder. Each file is cached by path, mtime and size,
 * so a reload only reads and parses the files that changed; linking is then redone (it is cheap).
 */
export class ArchitectureLoader {
  private cache = new Map<string, CacheEntry>();
  private lastGood: Model | null = null;
  private lastFingerprint = "";
  private lastModel: Model | null = null;

  constructor(readonly root: string) {}

  async load(options: { keepLastGood?: boolean } = {}): Promise<{ model: Model; stats: LoadStats }> {
    const rel = (await fg(["**/*"], { cwd: this.root, dot: false, onlyFiles: true })).sort();
    const stats: LoadStats = { files: rel.length, parsed: [], reused: 0, removed: [] };
    const seen = new Set(rel);
    for (const f of [...this.cache.keys()]) {
      if (seen.has(f)) continue;
      this.cache.delete(f);
      stats.removed.push(f);
    }

    const parsedFiles = await Promise.all(
      rel.map(async (file) => {
        const abs = path.join(this.root, file);
        const st = await stat(abs);
        const hit = this.cache.get(file);
        if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
          stats.reused++;
          return { file, entry: hit };
        }
        const parsed = await parseFile(file, await readFile(abs, "utf8"));
        const entry = { mtimeMs: st.mtimeMs, size: st.size, parsed };
        this.cache.set(file, entry);
        stats.parsed.push(file);
        return { file, entry };
      }),
    );

    const fingerprint = parsedFiles.map((p) => `${p.file}@${p.entry.mtimeMs}:${p.entry.size}`).join("|");
    let model = fingerprint === this.lastFingerprint && this.lastModel ? this.lastModel : link(parsedFiles.map((p) => p.entry.parsed));
    this.lastFingerprint = fingerprint;
    this.lastModel = model;

    const hasErrors = model.diagnostics.some((d) => d.severity === "error");
    if (!hasErrors) this.lastGood = model;
    else if (options.keepLastGood && this.lastGood) model = { ...this.lastGood, diagnostics: model.diagnostics, stale: true };
    return { model, stats };
  }
}

/** Formats a problem the way compilers do, so editors and CI logs can link to it. */
export function formatDiagnostic(d: Model["diagnostics"][number], root = "architecture"): string {
  return `${root}/${d.file}:${d.line}:${d.col} ${d.severity}: ${d.message}${d.hint ? `\n    ${d.hint}` : ""}`;
}

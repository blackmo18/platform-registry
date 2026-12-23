import fg from "fast-glob";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { MAP_DIR, applyCodeMap } from "../code-map";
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
  /** A code map file is kept as text: it is read against the finished model. */
  parsed: ParsedFile | { file: string; text: string };
}

/**
 * Loads the architecture folder, and the code map next to it. Each file is cached by path, mtime and size,
 * so a reload only reads and parses the files that changed; linking is then redone (it is cheap).
 */
export class ArchitectureLoader {
  private cache = new Map<string, CacheEntry>();
  private lastGood: Model | null = null;
  private lastFingerprint = "";
  private lastModel: Model | null = null;

  constructor(readonly root: string) {}

  async load(options: { keepLastGood?: boolean } = {}): Promise<{ model: Model; stats: LoadStats }> {
    const rel = (await fg(["**/*", `${MAP_DIR}/**/*.{yaml,yml}`], { cwd: this.root, dot: false, onlyFiles: true })).sort();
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
        const text = await readFile(abs, "utf8");
        const parsed = file.startsWith(MAP_DIR) ? { file, text } : await parseFile(file, text);
        const entry = { mtimeMs: st.mtimeMs, size: st.size, parsed };
        this.cache.set(file, entry);
        stats.parsed.push(file);
        return { file, entry };
      }),
    );

    const fingerprint = parsedFiles.map((p) => `${p.file}@${p.entry.mtimeMs}:${p.entry.size}`).join("|");
    let model = fingerprint === this.lastFingerprint && this.lastModel ? this.lastModel : build(parsedFiles.map((p) => p.entry.parsed));
    this.lastFingerprint = fingerprint;
    this.lastModel = model;

    const hasErrors = model.diagnostics.some((d) => d.severity === "error");
    if (!hasErrors) this.lastGood = model;
    else if (options.keepLastGood && this.lastGood) model = { ...this.lastGood, diagnostics: model.diagnostics, stale: true };
    return { model, stats };
  }
}

function build(files: CacheEntry["parsed"][]): Model {
  const isMap = (f: CacheEntry["parsed"]): f is { file: string; text: string } => f.file.startsWith(MAP_DIR);
  const model = link(files.filter((f): f is ParsedFile => !isMap(f)));
  applyCodeMap(model, files.filter(isMap));
  return model;
}

/** Formats a problem the way compilers do, so editors and CI logs can link to it. */
export function formatDiagnostic(d: Model["diagnostics"][number], root = "architecture"): string {
  // A code map file sits next to the architecture folder: architecture/../code-map/x is code-map/x.
  return `${`${root}/${d.file}`.replace(/[^/]+\/\.\.\//, "")}:${d.line}:${d.col} ${d.severity}: ${d.message}${d.hint ? `\n    ${d.hint}` : ""}`;
}

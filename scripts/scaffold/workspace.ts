import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface Change {
  path: string;
  action: "created" | "updated" | "removed";
}

/** Something the command cannot do. Its message says what to do instead. */
export class ScaffoldError extends Error {}

/** The loader reads both extensions, so both count as "it exists". */
const spellings = (rel: string) => (rel.endsWith(".yaml") ? [rel, rel.replace(/\.yaml$/, ".yml")] : [rel]);

/**
 * Files under the architecture folder, with changes held back until commit, so a command that fails
 * part way writes nothing. Paths are relative to the folder and use forward slashes.
 */
export class Workspace {
  private readonly pending = new Map<string, Change & { content: string }>();
  private readonly removed = new Set<string>();

  constructor(readonly root: string) {}

  /** The path the file has now, or null. */
  find(rel: string): string | null {
    return spellings(rel).find((p) => this.pending.has(p) || (!this.removed.has(p) && existsSync(path.join(this.root, p)))) ?? null;
  }

  read(rel: string): string {
    return this.pending.get(rel)?.content ?? readFileSync(path.join(this.root, rel), "utf8");
  }

  /** Names of the files in a folder, saved ones only. */
  list(dir: string): string[] {
    const full = path.join(this.root, dir);
    return existsSync(full) ? readdirSync(full).sort() : [];
  }

  create(rel: string, content: string): void {
    const taken = this.find(rel);
    if (taken) throw new ScaffoldError(`architecture/${taken} already exists.`);
    this.pending.set(rel, { path: rel, action: "created", content });
  }

  update(rel: string, content: string): void {
    this.pending.set(rel, { path: rel, action: this.pending.get(rel)?.action ?? "updated", content });
  }

  /** Takes a saved file away; a folder it leaves empty goes with it. */
  remove(rel: string): void {
    this.pending.delete(rel);
    this.removed.add(rel);
  }

  commit(dryRun: boolean): Change[] {
    const all = [...this.pending.values()];
    if (!dryRun) {
      for (const f of all) {
        const file = path.join(this.root, f.path);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, f.content);
      }
      for (const rel of this.removed) {
        rmSync(path.join(this.root, rel), { force: true });
        for (let dir = path.dirname(rel); dir !== "." && existsSync(path.join(this.root, dir)) && !readdirSync(path.join(this.root, dir)).length; dir = path.dirname(dir)) rmdirSync(path.join(this.root, dir));
      }
    }
    return [...all.map(({ path: p, action }) => ({ path: p, action })), ...[...this.removed].map((p): Change => ({ path: p, action: "removed" }))];
  }
}

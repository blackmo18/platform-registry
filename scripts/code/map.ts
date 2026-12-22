import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isOwner, mapHeader, mapPath, mapText, ownEntries } from "../../src/core/code-search";
import type { Model } from "../../src/core/model/types";

/** The reference files are kept next to the architecture folder. */
export const mapDirOf = (root: string) => path.join(root, "..", "code-map");
export const readMap = (dir: string, scope: string): string | null => {
  const file = path.join(dir, mapPath(scope));
  return existsSync(file) ? readFileSync(file, "utf8") : null;
};
/** What the reference file should say now. The file count is the one last counted, unless a new one is given. */
export const freshMap = (m: Model, dir: string, scope: string, files?: number) => mapText(m, scope, files ?? mapHeader(readMap(dir, scope) ?? "").files);

export function writeMap(m: Model, dir: string, scope: string, files?: number): boolean {
  const text = freshMap(m, dir, scope, files);
  if (readMap(dir, scope) === text) return false;
  const file = path.join(dir, mapPath(scope));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return true;
}

/** Services and libraries that should have a reference file: they have a link, or had one. */
export function mappedScopes(m: Model, dir: string): string[] {
  return Object.values(m.entities).filter(isOwner)
    .filter((e) => readMap(dir, e.address) !== null || (ownEntries(m, e.address).some((x) => x.code.length) && (e.kind === "service" || !insideService(m, e.address))))
    .map((e) => e.address).sort();
}
/** A library inside a service without a repo of its own is in the service's file. */
const insideService = (m: Model, a: string) => {
  const l = m.entities[a];
  return l?.kind === "library" && l.level === "service" && !l.repo;
};

/** Files that no longer match the YAML. */
export const staleMaps = (m: Model, dir: string) => mappedScopes(m, dir).filter((s) => readMap(dir, s) !== freshMap(m, dir, s));

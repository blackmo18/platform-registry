import { LineCounter, isMap, isPair, isScalar, isSeq, parseDocument, type Node } from "yaml";
import { libraryOf, withVersion, withoutVersion, type Address } from "./address";
import { codeProblem, parseCode, repoOf, type CodeRef } from "./code-ref";
import type { Diagnostic, Feature, FunctionEntity, Library, Model, Service } from "./model/types";
import { closest } from "./text";

/**
 * Where things are written, kept apart from the design: `code-map/`, next to `architecture/`, maps an address to
 * `path#symbol`. The architecture files never mention code, and a link that goes wrong never changes a diagram.
 */

/** The folder, relative to the architecture folder. */
export const MAP_DIR = "../code-map";
/** The file a service's or library's links are written to. Any file in the folder is read; this only keeps them tidy. */
export const mapFile = (scope: Address) => `${MAP_DIR}/${withoutVersion(scope).replace(/^lib\//, "libraries/")}.yaml`;

/** A step or group is `<owner>#<id>`, a part of its pattern `<owner>#<id>/<part>`, a layer `<service>#<layer>`. Features and libraries always name their line, so a link stays with it when another line becomes the default. */
export function mapKey(m: Model, owner: Address, part?: string): string {
  const e = m.entities[owner];
  const lib = libraryOf(owner);
  const major = e?.kind === "feature" ? e.major : lib ? (m.entities[lib] as Library | undefined)?.major : undefined;
  return `${major === undefined ? owner : withVersion(owner, major)}${part ? `#${part}` : ""}`;
}

/** `<feature>@v<n>#tests`: the feature's tests. A step or group with that id keeps the address for itself. */
export const TESTS = "tests";

/** Puts the links on the model's features, functions, steps and groups, and reports the ones that can't be used. */
export function applyCodeMap(m: Model, files: { file: string; text: string }[]): void {
  if (!files.length) return;
  const targets = new Map<string, { owner: Feature | FunctionEntity | Service; on: { code?: CodeRef[]; tests?: CodeRef[] }; field: "code" | "tests" }>();
  for (const e of Object.values(m.entities)) {
    if (e.kind === "service") for (const l of e.layers) targets.set(mapKey(m, e.address, l.id), { owner: e, on: l, field: "code" });
    if (e.kind !== "feature" && e.kind !== "function") continue;
    targets.set(mapKey(m, e.address), { owner: e, on: e, field: "code" });
    if (e.kind === "feature") targets.set(mapKey(m, e.address, TESTS), { owner: e, on: e, field: "tests" });
    for (const x of [...e.groups, ...e.steps]) {
      targets.set(mapKey(m, e.address, x.id), { owner: e, on: x, field: "code" });
      for (const p of x.pattern?.parts ?? []) targets.set(mapKey(m, e.address, p.id), { owner: e, on: p, field: "code" });
    }
  }
  const noRepo = new Set<Address>();
  for (const { file, text } of files) {
    const lines = new LineCounter();
    const doc = parseDocument(text, { lineCounter: lines });
    const report = (at: number, severity: Diagnostic["severity"], message: string, hint: string) => {
      const { line, col } = lines.linePos(at);
      m.diagnostics.push({ file, line, col, severity, group: severity === "error" ? "Invalid files" : "Consistency", message, hint });
    };
    const shape = "Write one link per line: <platform>/<service>/<feature>@v<n>#<step>: path/to/file#symbol";
    if (doc.errors.length) {
      for (const e of doc.errors) report(e.pos[0], "error", `Not valid YAML: ${e.message.split("\n")[0]}`, shape);
      continue;
    }
    if (!doc.contents) continue;
    if (!isMap(doc.contents)) {
      report(0, "error", "A code map is a list of address: path#symbol lines.", shape);
      continue;
    }
    for (const pair of doc.contents.items) {
      if (!isPair(pair)) continue;
      const keyNode = pair.key as Node;
      const key = String(isScalar(keyNode) ? keyNode.value : keyNode);
      const at = keyNode.range![0];
      const nodes = (isSeq(pair.value) ? pair.value.items : [pair.value]) as (Node | null)[];
      const values = nodes.map((n) => (isScalar(n) && typeof n.value === "string" ? n.value : ""));
      const bad = values.findIndex((v) => codeProblem(v));
      if (!values.length || bad >= 0) {
        report(nodes[bad]?.range?.[0] ?? at, "error", `The link of ${key} ${codeProblem(values[bad] ?? "")}.`, shape);
        continue;
      }
      // `src/a.ts #run`: YAML reads " #run" as a comment, which would quietly link the whole file.
      const end = pair.value ? (pair.value as Node).range![1] : at;
      const lost = isScalar(pair.value) && !values[0].includes("#") && /^[ \t]+#([^\s#]\S*)/.exec(text.slice(end));
      if (lost) {
        report(end, "error", `The link of ${key} has a space before #${lost[1]}, so the symbol is read as a comment.`, `Write ${key}: ${values[0]}#${lost[1]} (or "# ${lost[1]}" if it is a comment).`);
        continue;
      }
      const t = targets.get(key);
      if (!t) {
        const [owner, part] = key.split("#");
        const e = m.entities[owner];
        const exact = e?.kind === "feature" || e?.kind === "function" ? mapKey(m, owner, part) : key;
        const guess = targets.has(exact) ? exact : closest(key, [...targets.keys()]);
        report(at, "warning", `${key} is not a feature, function, step, group, part of a pattern or layer of a service.`, `${guess ? `Did you mean ${guess}? ` : ""}Correct the address after a rename, or delete the line.`);
        continue;
      }
      if (t.on[t.field]) {
        report(at, "warning", `${key} is already linked in another code map file.`, "Keep one of the two.");
        continue;
      }
      t.on[t.field] = values.map(parseCode);
      const archived = t.owner.kind === "feature" && t.owner.status === "archived";
      if (!archived && !noRepo.has(t.owner.address) && !repoOf(m.entities, t.owner.address)) {
        noRepo.add(t.owner.address);
        report(at, "warning", `${t.owner.name} has code links, but no repo to find them in.`, "Write repo: host/owner/name[/folder] in its service.yaml (or library.yaml, or platform.yaml): the paths start from there.");
      }
    }
  }
}

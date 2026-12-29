import path from "node:path/posix";
import type { CodeRef } from "../../src/core/code-ref";
import { namesOf, type Entry } from "../../src/core/code-search";
import type { Feature, FunctionEntity, Model, Service } from "../../src/core/model/types";
import { PATTERNS, STYLES, type Pattern } from "../../src/core/patterns";
import type { Checkout } from "./checkout";

/**
 * Whether the code has the shape its design asks for: the roles of each pattern, and the layers of a service's
 * style. It reads names, not meaning, so it works in any language and can't judge whether an interface is well cut.
 */
export interface Shape {
  address: string;
  /** "Adapter", "Ports and adapters". */
  what: string;
  /** unsure: two roles share a file, so names in it say nothing. planned: a part isn't linked or written yet. */
  state: "holds" | "unsure" | "planned" | "broken";
  why?: string;
}

/** A file without comments, so a class named only in one doesn't count. */
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$|^\s*(?:#(?!\[|include)|--).*$/gm, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const has = (text: string, name: string) => new RegExp(`(?<![\\p{L}\\p{N}_$])${escape(name)}(?![\\p{L}\\p{N}_$])`, "u").test(bare(text));

/** The code files of a folder. */
export const under = (c: Checkout, folder: string) => c.sources().filter((f) => f.startsWith(`${folder.replace(/\/+$/, "")}/`));

export function shapeOf(m: Model, scope: string, c: Checkout, entries: Entry[]): Shape[] {
  const at = new Map(entries.map((e) => [e.address, e]));
  const out: Shape[] = [];
  for (const e of entries) {
    if (e.kind !== "step" && e.kind !== "group") continue;
    const owner = m.entities[e.owner] as Feature | FunctionEntity;
    const id = e.address.split("#")[1];
    const node = (e.kind === "step" ? owner.steps : owner.groups).find((x) => x.id === id)!;
    if (node.pattern) out.push(patternShape(node.pattern, e, at, c, "group" in node ? node.group : undefined));
  }
  const s = m.entities[scope] as Service | undefined;
  if (s?.kind === "service" && s.style && at.has(`${scope}#${s.layers[0].id}`)) out.push(styleShape(s, at, c));
  return out;
}

const verdict = (address: string, what: string, broken: string[], planned: string[], unsure: string[]): Shape => {
  const [state, why] = broken.length ? ["broken" as const, broken] : planned.length ? ["planned" as const, planned] : unsure.length ? ["unsure" as const, unsure] : ["holds" as const, []];
  return { address, what, state, ...(why.length ? { why: [...new Set(why)].join("; ") } : {}) };
};

function patternShape(p: Pattern, host: Entry, at: Map<string, Entry>, c: Checkout, group?: string): Shape {
  const def = PATTERNS[p.use];
  const missing: string[] = [];
  const unsure: string[] = [];
  const broken: string[] = [];
  /** The linked places of a role, each with the name other code knows it by: `EmailSender` of `EmailSender.send`. */
  type Place = { label: string; ref: CodeRef; text: string; name: string };
  const read = (label: string, address: string): Place[] => {
    const code = at.get(address)?.code ?? [];
    if (!code.length) missing.push(`${label} has no code link`);
    return code.flatMap((ref) => {
      const text = c.read(ref.path);
      if (text === null) missing.push(`${label}: no file ${ref.path}`);
      const name = ref.symbol ? namesOf(ref.symbol)[0] : path.basename(ref.path).replace(/\..*$/, "");
      return text === null ? [] : [{ label, ref, text, name }];
    });
  };
  // A step with no link of its own is part of its group's code.
  const own = host.code.length || !group ? host.address : `${host.owner}#${group}`;
  const places = new Map<string, Place[][]>([["host", [read(host.address.split("#")[1], own)]]]);
  for (const r of p.roles) if (r.is !== "call") places.set(r.role, r.names.map((n) => read(n, r.is === "step" ? `${host.owner}#${n}` : `${host.address}/${n}`)));
  for (const [a, rule, b] of def.rules)
    for (const from of places.get(a) ?? [])
      for (const to of places.get(b) ?? []) {
        if (!from.length || !to.length) continue;
        // Each other's file: the name is there because it is declared there.
        if (from.some((x) => to.some((y) => x.ref.path === y.ref.path))) unsure.push(`${from[0].label} and ${to[0].label} are both in ${to[0].ref.path}, so look yourself`);
        else if (rule === "names") {
          if (!from.some((x) => to.some((y) => has(x.text, y.name)))) broken.push(`${from[0].label} (${from[0].ref.path}) never names ${to[0].name} (role: ${b})`);
        } else for (const x of from) for (const y of to) if (has(x.text, y.name)) broken.push(`${x.label} (${x.ref.path}) names ${y.name}, which it should not know (role: ${b})`);
      }
  // Code that is there and wrong is broken, also in a draft. What isn't there yet is only planned in one.
  return verdict(host.address, def.name, host.planned ? broken : [...broken, ...missing], missing, unsure);
}

function styleShape(s: Service, at: Map<string, Entry>, c: Checkout): Shape {
  const def = STYLES[s.style!];
  const missing: string[] = [];
  const broken: string[] = [];
  const folders = new Map(s.layers.map((l) => [l.id, (l.code ?? []).map((x) => x.path.replace(/\/+$/, ""))]));
  for (const [id, list] of folders) {
    if (!list.length) missing.push(`layer ${id} has no folder linked`);
    for (const f of list) if (!under(c, f).length) missing.push(`no code in ${f}/`);
  }
  for (const [a, b] of def.avoids)
    for (const from of folders.get(a)!)
      for (const file of under(c, from))
        for (const to of folders.get(b)!) if (reaches(file, bare(c.read(file) ?? ""), to)) broken.push(`${a} uses ${b}: ${file}`);
  const planned = at.get(`${s.address}#${s.layers[0].id}`)!.planned;
  return verdict(s.address, def.name, planned ? broken : [...broken, ...missing], missing, []);
}

/** Whether a file names something in a folder: a relative import that leads there, or its path as a package or module. */
function reaches(file: string, text: string, folder: string): boolean {
  for (const [, spec] of text.matchAll(/["'](\.{1,2}\/[^"'\n]*)["']/g)) {
    const to = path.join(path.dirname(file), spec);
    if (to === folder || to.startsWith(`${folder}/`)) return true;
  }
  // com.example.loans.adapters, crate::loans::adapters, loans/adapters: two folders are enough to know it by.
  const tail = folder.split("/").slice(-2).map(escape);
  if (tail.length < 2) return new RegExp(`^\\s*(?:import|from|using|use|require)\\b.*(?<![\\p{L}\\p{N}_])${tail[0]}(?![\\p{L}\\p{N}_])`, "mu").test(text);
  return new RegExp(`(?<![\\p{L}\\p{N}_])${tail.join("(?:[./\\\\]|::)")}(?![\\p{L}\\p{N}_])`, "u").test(text);
}

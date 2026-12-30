import { parse } from "yaml";
import { compare, valid } from "semver";
import { VERSIONED_KINDS, withVersion, withoutVersion, type Address } from "./address";
import { mapKey } from "./code-map";
import { featureBrief } from "./context";
import { stableStringify } from "./model/fingerprint";
import type { Call, Diagnostic, Entity, Feature, FunctionEntity, Group, Lifecycle, Model, Step } from "./model/types";

/**
 * What a change does to the design: two loaded models compared, for the review of a pull request. A reviewer
 * of YAML sees lines; this says which steps, calls, side effects and gaps came and went, and who is affected.
 * Pure: reading the two sides, from git and from disk, is scripts/diff.ts.
 */

/** One side: its model, and every file's text by its path in the architecture folder. */
export interface Side {
  model: Model;
  files: ReadonlyMap<string, string>;
}

interface Named { kind: Entity["kind"]; address: Address; name: string }
export interface Changed extends Named {
  changes: string[];
  effects: { added: string[]; removed: string[] };
  gaps: { added: string[]; resolved: string[] };
  /** Who calls it now. */
  callers: string[];
}
export interface Unbumped { file: string; was: string; now: string }
export interface Diff {
  added: Named[];
  /** With who called it before. */
  removed: (Named & { callers: string[] })[];
  /** A bare address that now reaches another line. */
  defaults: { address: Address; from: number; to: number }[];
  changed: Changed[];
  contracts: string[];
  problems: Diagnostic[];
  /** Files whose content changed while `version:` did not go up. */
  unbumped: Unbumped[];
}

/** An entity's own line, so making another line the default is not read as a change to both. */
function keyOf(m: Model, e: Entity): string {
  if (e.kind === "event") return e.address;
  return VERSIONED_KINDS.includes(e.kind) ? withVersion(e.address, (e as Entity & Lifecycle).major) : mapKey(m, e.address);
}
const byKey = (m: Model) => new Map(Object.values(m.entities).map((e) => [keyOf(m, e), e]));
const named = (key: string, e: Entity): Named => ({ kind: e.kind, address: key, name: e.name });
const same = (a: unknown, b: unknown) => stableStringify(a ?? null) === stableStringify(b ?? null);
const minus = (a: string[], b: string[]) => a.filter((x) => !b.includes(x));
const quote = (v: unknown) => (v === undefined || v === "" ? "nothing" : `"${typeof v === "string" ? v : JSON.stringify(v)}"`);

/** `Label: "a" → "b"` for each key that differs. */
function fields<T extends object>(a: T, b: T, keys: [keyof T, string][]): string[] {
  return keys.filter(([k]) => !same(a[k], b[k])).map(([k, label]) => `${label}: ${quote(a[k])} → ${quote(b[k])}`);
}
function lists(label: string, a: string[], b: string[]): string[] {
  const added = minus(b, a);
  const removed = minus(a, b);
  return [...(added.length ? [`${label} added: ${added.join("; ")}`] : []), ...(removed.length ? [`${label} removed: ${removed.join("; ")}`] : [])];
}

const targetOf = (c: Call) => c.to ?? (c.group ? `group ${c.group}` : c.ref);
/** Where its parts are in the code is the code map's, not the design's. */
const patternOf = (x: Step | Group) => x.pattern && [x.pattern.use, x.pattern.why, ...x.pattern.roles.map((r) => `${r.role}: ${r.names.join(", ")}`)].join("; ");
const payload = (p: Step["in"]) => p.names?.join(", ") ?? p.text ?? "";
const nextOf = (n: Step["next"] | Group["next"]) => (n === "end" ? "end" : (n ?? []).map((l) => (l.when ? `${l.when} -> ${l.to}` : l.otherwise ? `else -> ${l.to}` : l.to)).join(", "));

function stepChanges(a: Step, b: Step): string[] {
  const flat = (s: Step) => ({ ...s, inText: payload(s.in), outText: payload(s.out), nextText: nextOf(s.next), patternText: patternOf(s), mapText: s.map.map(([x, y]) => `${x} → ${y}`).join(", ") });
  const out = fields(flat(a), flat(b), [["label", "label"], ["kind", "kind"], ["group", "group"], ["does", "does"], ["inText", "in"], ["outText", "out"], ["nextText", "next"], ["patternText", "pattern"], ["mapText", "map"]]);
  out.push(...lists("rule", a.rules, b.rules));
  const before = new Map(a.calls.map((c) => [c.id, c]));
  const after = new Map(b.calls.map((c) => [c.id, c]));
  // A call's id defaults to its target, so pointing a call somewhere else reads as one gone and one new.
  for (const [id, c] of after) if (!before.has(id)) out.push(`now calls ${targetOf(c)}`);
  for (const [id, c] of before) if (!after.has(id)) out.push(`no longer calls ${targetOf(c)}`);
  for (const [id, c] of after) {
    const was = before.get(id);
    if (!was) continue;
    const flatCall = (x: Call) => ({ target: targetOf(x), sends: x.sends, gets: x.gets, effect: x.effect, async: x.async });
    out.push(...fields(flatCall(was), flatCall(c), [["target", "to"], ["sends", "sends"], ["gets", "gets"], ["effect", "effect"], ["async", "async"]]).map((x) => `call ${id}, ${x}`));
  }
  return out;
}

function processChanges(a: Feature | FunctionEntity, b: Feature | FunctionEntity): string[] {
  const out: string[] = [];
  const part = <T extends { id: string }>(what: string, was: T[], now: T[], label: (x: T) => string, changes: (x: T, y: T) => string[]) => {
    for (const x of now) {
      const old = was.find((y) => y.id === x.id);
      if (!old) out.push(`${what} added: \`${x.id}\` ${label(x)}`);
      else out.push(...changes(old, x).map((c) => `${what} \`${x.id}\`: ${c}`));
    }
    for (const x of was) if (!now.some((y) => y.id === x.id)) out.push(`${what} removed: \`${x.id}\` ${label(x)}`);
  };
  part("step", a.steps, b.steps, (s) => s.label, stepChanges);
  part("group", a.groups, b.groups, (g) => g.title, (x, y) => {
    const flat = (g: Group) => ({ ...g, inText: payload(g.in), outText: Object.entries(g.sources).map(([n, s]) => `${n} from ${s}`).join(", "), nextText: nextOf(g.next), patternText: patternOf(g) });
    return fields(flat(x), flat(y), [["title", "title"], ["description", "description"], ["inText", "in"], ["outText", "out"], ["parallel", "parallel"], ["final", "final"], ["nextText", "next"], ["patternText", "pattern"]]);
  });
  const kept = (s: Step[], other: Step[]) => s.map((x) => x.id).filter((id) => other.some((y) => y.id === id));
  if (!same(kept(a.steps, b.steps), kept(b.steps, a.steps))) out.push(`steps reordered: ${b.steps.map((s) => s.id).join(", ")}`);
  return out;
}

const fieldText = (list: { name: string; type: string; rule?: string }[]) => list.map((x) => `${x.name}: ${x.type}${x.rule ? ` (${x.rule})` : ""}`);
/** The default line is `current` in the model whatever its file says, so live → current is only a default moving. */
const statusOf = (f: Feature) => (f.status === "current" ? "live" : f.status);

function featureChange(base: Model, head: Model, a: Feature, b: Feature, key: string): Changed {
  const was = featureBrief(base, a.address);
  const now = featureBrief(head, b.address);
  const flat = (f: Feature) => ({ name: f.name, summary: f.summary, status: statusOf(f), sunset: f.sunset, entry: `${f.entry.badge} ${f.entry.label}`, line: f.entry.line, fn: f.entry.fn?.name });
  const effect = (f: Feature) => f.emits.map((e) => e.label);
  const gap = (g: { kind: string; text: string }) => `[${g.kind}] ${g.text}`;
  return {
    ...named(key, b),
    changes: [
      ...fields(flat(a), flat(b), [["name", "name"], ["summary", "summary"], ["status", "status"], ["sunset", "sunset"], ["entry", "entry"], ["line", "contract line"], ["fn", "entry function"]]),
      ...lists("input", fieldText(a.input), fieldText(b.input)),
      ...lists("output", fieldText(a.output), fieldText(b.output)),
      ...lists("error", a.errors.map((e) => e.join(" ")), b.errors.map((e) => e.join(" "))),
      ...lists("outcome", (a.outcome ?? []).map((o) => o.join(": ")), (b.outcome ?? []).map((o) => o.join(": "))),
      ...processChanges(a, b),
    ],
    effects: { added: minus(effect(b), effect(a)), removed: minus(effect(a), effect(b)) },
    gaps: { added: minus(now.gaps.map(gap), was.gaps.map(gap)), resolved: minus(was.gaps.map(gap), now.gaps.map(gap)) },
    callers: now.callers,
  };
}

const usersOf = (m: Model, address: Address): string[] =>
  Object.values(m.entities).flatMap((e) => {
    if (e.kind === "feature" || e.kind === "function") return e.steps.filter((s) => s.calls.some((c) => c.to === address)).map((s) => `${e.name} (${e.address}), step ${s.id}`);
    if (e.kind === "client" || e.kind === "service") return e.uses.some((u) => u.to === address && u.origin === "declared") ? [`${e.name} (${e.address}), uses`] : [];
    return [];
  });

/** A file's content without its version, or null when it can't be read. Comments and layout don't count. */
function contentOf(text: string): { version: string; rest: string } | null {
  try {
    const doc = parse(text) as Record<string, unknown> | null;
    if (!doc || typeof doc !== "object") return null;
    const contract = "openapi" in doc || "asyncapi" in doc;
    const { version, ...rest } = (contract ? doc.info : doc) as Record<string, unknown>;
    return typeof version === "string" && valid(version) ? { version, rest: stableStringify(contract ? { ...doc, info: rest } : rest) } : null;
  } catch {
    return null; // check reports a file that doesn't parse
  }
}

/** Files changed in place whose version did not go up (review 3.5). */
export function unbumpedFiles(base: Side["files"], head: Side["files"]): Unbumped[] {
  const out: Unbumped[] = [];
  for (const [file, text] of [...head].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const before = base.get(file);
    if (before === undefined || before === text || !/\.ya?ml$/.test(file)) continue;
    const was = contentOf(before);
    const now = contentOf(text);
    if (was && now && was.rest !== now.rest && compare(now.version, was.version) <= 0) out.push({ file, was: was.version, now: now.version });
  }
  return out;
}

export function diffModels(base: Side, head: Side): Diff {
  const was = byKey(base.model);
  const now = byKey(head.model);
  const d: Diff = { added: [], removed: [], defaults: [], changed: [], contracts: [], problems: [], unbumped: unbumpedFiles(base.files, head.files) };
  for (const [key, e] of now) if (!was.has(key)) d.added.push(named(key, e));
  for (const [key, e] of was) if (!now.has(key)) d.removed.push({ ...named(key, e), callers: usersOf(base.model, e.address) });
  for (const [key, b] of now) {
    const a = was.get(key);
    if (!a || a.kind !== b.kind) continue;
    if (VERSIONED_KINDS.includes(b.kind) && b.address === withoutVersion(b.address)) {
      const before = base.model.entities[b.address] as (Entity & Lifecycle) | undefined;
      const to = (b as Entity & Lifecycle).major;
      if (before && before.major !== to) d.defaults.push({ address: b.address, from: before.major, to });
    }
    if (a.kind === "feature" && b.kind === "feature") {
      const c = featureChange(base.model, head.model, a, b, key);
      if (c.changes.length || [c.effects.added, c.effects.removed, c.gaps.added, c.gaps.resolved].some((x) => x.length)) d.changed.push(c);
      continue;
    }
    if (b.kind === "event") continue; // told by the contract file, and by the features that start from it
    const changes = a.kind === "function" && b.kind === "function"
      ? [...lists("input", fieldText(a.signature.input), fieldText(b.signature.input)), ...lists("output", fieldText(a.signature.output), fieldText(b.signature.output)), ...lists("throws", a.signature.throws, b.signature.throws), ...processChanges(a, b)]
      : [];
    const keys = changedKeys(base.files.get(a.source.file), head.files.get(b.source.file)).filter((k) => b.kind !== "function" || !["signature", "processes", "contract"].includes(k));
    if (keys.length) changes.unshift(`changed: ${keys.join(", ")}`);
    if (changes.length) d.changed.push({ ...named(key, b), changes, effects: { added: [], removed: [] }, gaps: { added: [], resolved: [] }, callers: usersOf(head.model, b.address) });
  }
  // A default whose line is new in this change.
  for (const { kind, address } of d.added) {
    const bare = withoutVersion(address);
    const b = head.model.entities[bare] as (Entity & Lifecycle) | undefined;
    const a = base.model.entities[bare] as (Entity & Lifecycle) | undefined;
    if (VERSIONED_KINDS.includes(kind) && a && b && a.major !== b.major && address === withVersion(bare, b.major)) d.defaults.push({ address: bare, from: a.major, to: b.major });
  }
  const isContract = (f: string) => /\/contracts\/v\d+\//.test(f);
  d.contracts = [...new Set([...base.files.keys(), ...head.files.keys()])].filter((f) => isContract(f) && base.files.get(f) !== head.files.get(f)).sort();
  const problem = (x: Diagnostic) => `${x.file} ${x.message}`;
  const known = new Set(base.model.diagnostics.map(problem));
  d.problems = head.model.diagnostics.filter((x) => !known.has(problem(x)));
  const order = (a: Named, b: Named) => (a.address < b.address ? -1 : 1);
  d.added.sort(order);
  d.removed.sort(order);
  d.changed.sort(order);
  return d;
}

/** Top-level keys of an entity file that differ, version aside. */
function changedKeys(before: string | undefined, after: string | undefined): string[] {
  if (before === undefined || after === undefined || before === after) return [];
  try {
    const a = (parse(before) ?? {}) as Record<string, unknown>;
    const b = (parse(after) ?? {}) as Record<string, unknown>;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== "version" && !same(a[k], b[k]));
  } catch {
    return [];
  }
}

const isEmpty = (d: Diff) => !Object.values(d).some((list) => (list as unknown[]).length);

/** The diff as Markdown, ready for a pull request comment. */
export function diffMarkdown(d: Diff, against: string): string {
  const out = [`# Design changes against ${against}`, ""];
  if (isEmpty(d)) return [...out, "No change to the design.", ""].join("\n");
  const section = (title: string, items: string[]) => items.length && out.push(`## ${title}`, "", ...items.map((x) => `- ${x}`), "");
  const effects = d.changed.flatMap((c) => [...c.effects.added.map((e) => `new: ${c.name} ${e}`), ...c.effects.removed.map((e) => `gone: ${c.name} no longer ${e}`)]);
  section("Side effects", effects);
  section("New problems from check", d.problems.map((p) => `${p.severity}: ${p.message} (\`${p.file}:${p.line}\`)`));
  section("Changed without a version bump", d.unbumped.map((u) => `\`${u.file}\` is ${u.now === u.was ? `still ${u.now}` : `${u.now}, was ${u.was}`}`));
  section("Added", d.added.map((x) => `${x.kind} ${x.name} \`${x.address}\``));
  section("Removed", d.removed.map((x) => `${x.kind} ${x.name} \`${x.address}\`${x.callers.length ? `, which was called by: ${x.callers.join("; ")}` : ""}`));
  section("Default line moved", d.defaults.map((x) => `\`${x.address}\` now reaches v${x.to}, was v${x.from}`));
  if (d.changed.length) out.push("## Changed", "");
  for (const c of d.changed) {
    out.push(`### ${c.name} \`${c.address}\``, "", ...c.changes.map((x) => `- ${x}`));
    for (const g of c.gaps.added) out.push(`- new gap: ${g}`);
    for (const g of c.gaps.resolved) out.push(`- gap resolved: ${g}`);
    if (c.callers.length) out.push(`- affects: ${c.callers.join("; ")}`);
    out.push("");
  }
  section("Contract files", d.contracts.map((f) => `\`${f}\``));
  return out.join("\n");
}

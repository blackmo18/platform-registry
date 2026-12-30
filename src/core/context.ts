import type { Address } from "./address";
import { PATTERNS, rulesInWords, STYLES, type Pattern } from "./patterns";
import { codeText, inRepo, repoOf, type CodeRef } from "./code-ref";
import { isDefaultLine, loadedBy } from "./versions";
import { callVerb, consumedBy, needsEffect } from "./model/effects";
import type { Client, Diagnostic, Entity, Feature, Model, Payload, Service, Step } from "./model/types";
import { numbered } from "./model/types";

/**
 * A feature as one brief: what a developer, a tester or a reviewer needs before touching it.
 * Built from the linked model only, so it says exactly what the diagram says, and nothing the files don't.
 *
 * - `scenarios` are what to check: one per contract error, rule, branch, call outcome and one-way guarantee.
 *   They are prompts for acceptance criteria and tests, not the tests themselves.
 * - `gaps` are what looks missing or inconsistent in the design. They are not errors: `npm run check` passes
 *   with them. A reviewer decides whether each one is intended.
 */
export interface Brief {
  address: Address;
  name: string;
  summary: string;
  version: string;
  /** Where this line is in its life, and every line of the feature (this one included), each with what calls it. */
  status: string;
  sunset?: string;
  versions: { address: Address; version: string; status: string; sunset?: string; callers: number }[];
  file: string;
  /** Where the feature is written, or will be for a draft: paths from the root of the repo. */
  code?: string[];
  /** Where its tests are, or will be for a draft. */
  tests?: string[];
  service: { address: Address; name: string; owner: string; runtime: string; repo?: string; style?: { name: string; layers: { id: string; what: string; code?: string[] }[]; avoids: [string, string][] } };
  entry: { label: string; badge: string; rows: [string, string][]; input: string[]; output: string[]; errors: [string, string][]; outcome: [string, string][] };
  steps: { number: string; id: string; group?: string; label: string; does?: string; in?: string; out?: string; rules: string[]; next: string[]; calls: string[]; code?: string[] }[];
  sideEffects: string[];
  /** How the code of a step or group is arranged, its functions' included. */
  patterns: { name: string; at: string; why: string; roles: { role: string; what: string; names: { name: string; code?: string[] }[] }[]; rules: string[]; test: string }[];
  /** Per step and group: each name it takes in and who makes it. */
  dataflow: string[];
  callers: string[];
  scenarios: { kind: Scenario; text: string; at?: string }[];
  gaps: { kind: Gap; text: string; at?: string }[];
  diagnostics: Diagnostic[];
}

export type Scenario = "happy-path" | "error" | "rule" | "branch" | "call-outcome" | "remote-change" | "dependency" | "async" | "parallel" | "delivery" | "pattern";
/** Words that say what happens on failure, in a rule or a call's gets. */
const FAILURE = /fail|error|retry|retries|timeout|time out|dead.?letter|alert|log|4\d\d|5\d\d/i;

export type Gap = "placeholder" | "no-errors" | "error-not-produced" | "error-not-in-contract" | "dual-write" | "left-behind" | "no-idempotency" | "unhandled-failure" | "unchecked-payload" | "no-description" | "no-sunset" | "deprecated-has-callers" | "async-no-failure-path" | "unnamed-feature";

/** HTTP error statuses written in prose: 400–599. */
const STATUS = /\b[45]\d\d\b/g;
/** A call whose `gets` names more than one result: "School | 404", "0 rows → ok · 1 row → 409". */
const ALTERNATIVES = /\||→|\bmiss\b|\btimeout\b/i;
const FAILURE_WORDS = /\b[45]\d\d\b|\btimeout\b|\bfail|\berror\b|\bretr|\bdown\b|\bunavailable\b/i;
/**
 * Text that `npm run new` writes for the author to replace. A scaffolded feature passes check on purpose,
 * so the brief is where it shows as unfinished. tests/unit/context.test.ts scaffolds one to keep this in step.
 */
const PLACEHOLDERS = /^(?:What this \w+ does\.|Checks the request\.|Returns the (?:result|reply)\.|Acts on what was received\.|Checks the request really comes from the sender\.)$|\bTODO\b/;
/** A rule that says what becomes of a write when a later step fails. */
const UNDO_WORDS = /\breleas(?:e[sd]?|ing)\b|\bund(?:o|oes|one)\b|\broll(?:s|ed)? back\b|\brevert(?:s|ed)?\b|\bcompensat|\bexpires?\b|\bmeant to stay\b|\bnothing (?:is |was )?(?:saved|stored|changed|updated|deleted)\b/i;
const ATOMIC_WORDS = /\boutbox\b|\bsame transaction\b|\btransactional(?:ly)? publish|\bCDC\b|\bdebezium\b/i;

const payload = (p: Payload) => (p.names?.length ? `[${p.names.join(", ")}]` : p.text);
const proseOf = (st: Step) => [st.label, st.does ?? "", st.out.text ?? "", ...st.rules, ...st.calls.map((c) => c.gets ?? ""), ...(Array.isArray(st.next) ? st.next.map((n) => n.when ?? "") : [])].join("\n");
const statusesIn = (s: string) => new Set(s.match(STATUS) ?? []);
/**
 * What a step says it answers, as opposed to what it is answered: its own words, and in a rule or a call's
 * gets only what follows the last →. "School | 404" is the other service's answer; "404 → stop with 422" answers 422.
 */
const afterArrow = (x: string) => (x.includes("→") ? x.slice(x.lastIndexOf("→") + 1) : x);
export const answersOf = (st: Step) =>
  statusesIn([st.label, st.does ?? "", st.out.text ?? "", ...st.rules.map(afterArrow), ...st.calls.map((c) => (c.gets?.includes("→") ? afterArrow(c.gets) : ""))].join("\n"));

/** Every step that can run before `id` on some path: by order, a link, or a call into a group. */
function stepsBefore(f: Feature, id: string): Set<string> {
  const preds = new Map<string, string[]>();
  for (const l of f.flow) preds.set(l.to, [...(preds.get(l.to) ?? []), l.from]);
  const groupSteps = new Map(f.groups.map((g) => [g.id, g.steps]));
  const groupOf = new Map(f.steps.map((st) => [st.id, st.group]));
  const before = new Set<string>();
  const seen = new Set<string>();
  const queue = [id, ...(groupOf.get(id) ? [groupOf.get(id)!] : [])];
  while (queue.length) {
    const n = queue.shift()!;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const p of preds.get(n) ?? []) {
      for (const st of groupSteps.get(p) ?? [p]) before.add(st);
      queue.push(p);
      const g = groupOf.get(p);
      if (g) queue.push(g);
    }
  }
  before.delete(id);
  return before;
}

export function featureBrief(m: Model, address: Address): Brief {
  const f = m.entities[address];
  if (!f || f.kind !== "feature") throw new Error(`${address} is not a feature. Write <platform>/<service>/<feature>, for example student/student/register.`);
  const s = m.entities[f.service] as Service;
  const name = (a: Address | null | undefined, ref = "") => (a && m.entities[a] ? `${m.entities[a].name} (${a})` : `${ref} (missing)`);
  const consumed = consumedBy(f.entry, m.entities);
  const scenarios: Brief["scenarios"] = [];
  const gaps: Brief["gaps"] = [];

  const repo = repoOf(m.entities, address);
  const pathsOf = (c: CodeRef[]) => c.map((x) => codeText({ ...x, path: inRepo(repo, x) }));
  const codeOf = (c: CodeRef[] | undefined) => (c?.length ? { code: pathsOf(c) } : {});

  const steps: Brief["steps"] = f.steps.map((st) => ({
    ...codeOf(st.code),
    number: st.number, id: st.id, group: st.group, label: st.label, does: st.does, in: payload(st.in), out: payload(st.out), rules: st.rules,
    next: st.next === "end" ? ["end"] : (st.next ?? []).map((n) => (n.when ? `${n.to} when ${n.when}` : n.otherwise ? `${n.to} otherwise` : n.to)),
    calls: st.calls.flatMap((c) => {
      const target = c.group ? `group ${c.group}` : name(c.to, c.ref);
      const t = c.to ? m.entities[c.to] : undefined;
      const verb = c.group ? "runs" : t ? callVerb(c, st, t as Entity, consumed) : "calls";
      const line = [`${verb} ${target}`, c.sends && `sends ${c.sends}`, c.gets && `gets ${c.gets}`].filter(Boolean).join(" · ");
      // A function of the service is part of this feature: its rules and calls are what has to be built and tested.
      const inside = t?.kind === "function" ? t.steps.flatMap((s) => [
        ...s.rules.map((r) => `in ${t.name}, ${s.label}: rule: ${r}`),
        ...s.calls.map((x) => `in ${t.name}, ${s.label}: ${[`to ${x.group ? `group ${x.group}` : name(x.to, x.ref)}`, x.sends && `sends ${x.sends}`, x.gets && `gets ${x.gets}`].filter(Boolean).join(" · ")}`),
      ]) : [];
      return [line, ...inside];
    }),
  }));

  // ---- Patterns: how the code is arranged ----
  const patterns: Brief["patterns"] = [];
  const addPatterns = (o: Pick<Feature, "steps" | "groups" | "name">, inside?: string) => {
    for (const x of [...o.groups, ...o.steps]) {
      const p: Pattern | undefined = x.pattern;
      if (!p) continue;
      const def = PATTERNS[p.use];
      const label = "label" in x ? x.label : x.title;
      const codeFor = (name: string, is: string) => (is === "part" ? codeOf(p.parts.find((y) => y.name === name)?.code) : is === "step" ? codeOf(o.steps.find((y) => y.id === name)?.code) : {});
      patterns.push({
        name: def.name, at: inside ? `${label}, in ${inside}` : label, why: p.why, test: def.test, rules: rulesInWords(p, "its own code"),
        roles: p.roles.map((r) => ({ role: r.role, what: def.roles[r.role].what, names: r.names.map((name) => ({ name, ...codeFor(name, r.is) })) })),
      });
    }
  };
  addPatterns(f);
  for (const t of new Set(f.steps.flatMap((st) => st.calls.map((c) => (c.to ? m.entities[c.to] : undefined))))) if (t?.kind === "function") addPatterns(t, t.name);

  // ---- Scenarios: what to check ----
  const success = f.entry.rows.find(([k]) => k === "Success")?.[1];
  const effects = f.emits.map((e) => e.label);
  scenarios.push({ kind: "happy-path", text: `${f.entry.label}: ${f.entry.reply === "response" ? `a valid request ${success ? `gets ${success}` : "gets its response"}` : "a run with valid input completes"}${effects.length ? `, and the feature ${effects.join(", ")}` : ""}.` });

  const stepsMentioning = (code: string) => f.steps.filter((st) => answersOf(st).has(code));
  // Status checks apply to any entry whose contract answers with status codes, whatever its protocol.
  const statusErrors = f.entry.errors.filter(([code]) => /^[45]\d\d$/.test(code));
  if (statusErrors.length) {
    for (const [code, why] of statusErrors) {
      const by = stepsMentioning(code);
      scenarios.push({ kind: "error", text: `${code} when ${why}.${by.length ? ` Produced by: ${by.map((x) => x.id).join(", ")}.` : ""}` });
      if (!by.length) gaps.push({ kind: "error-not-produced", text: `The contract lists ${code} (${why}), but no step says when it happens.`, at: f.entry.source?.file });
    }
    const declared = new Set(statusErrors.map(([c]) => c));
    for (const st of f.steps)
      for (const code of answersOf(st))
        if (!declared.has(code)) gaps.push({ kind: "error-not-in-contract", text: `Step "${st.id}" says ${code}, but the contract does not list it as a response, so clients are not told about it.`, at: `#process:${st.id}` });
  }

  for (const st of f.steps) for (const r of st.rules) scenarios.push({ kind: "rule", text: r, at: st.id });

  // A branch: one scenario per arm, tried in order, and the path when none holds.
  for (const st of f.steps) {
    if (!Array.isArray(st.next) || !st.next.some((n) => n.when || n.otherwise)) continue;
    const on = st.on ? st.calls.find((c) => c.id === st.on) : undefined;
    const who = on ? (on.to ? m.entities[on.to]?.name : undefined) ?? on.ref : undefined;
    for (const n of st.next) {
      if (n.when) scenarios.push({ kind: "branch", text: `When ${who ? `${who} answers ${n.when}` : n.when}, ${st.id} goes to ${n.to}.`, at: st.id });
      else if (n.otherwise) scenarios.push({ kind: "branch", text: `Otherwise (none of the above), ${st.id} goes to ${n.to}.`, at: st.id });
    }
    // No else: when no condition holds, the flow goes on to the next item. Still a path to test.
    if (st.fallthrough)
      scenarios.push({ kind: "branch", text: `Otherwise (none of the above), ${st.id} ${st.fallthrough === "return" ? "returns to the step that called its group" : st.fallthrough === "end" ? "ends the process" : `goes on to ${st.fallthrough}`}.`, at: st.id });
  }

  for (const st of f.steps)
    for (const c of st.calls) {
      if (c.group || !c.to) continue;
      const t = m.entities[c.to];
      if (c.gets && ALTERNATIVES.test(c.gets)) scenarios.push({ kind: "call-outcome", text: `${t?.name ?? c.ref} answers each of: ${c.gets}.`, at: st.id });
      // Something outside this service that can fail: is it said what happens then?
      const remote = t && !c.inProcess && (t.kind === "service" || t.kind === "feature" || (t.kind === "resource" && t.type === "external"));
      if (remote && !FAILURE_WORDS.test(`${c.gets ?? ""}\n${st.rules.join("\n")}\n${st.does ?? ""}`))
        gaps.push({ kind: "unhandled-failure", text: `Step "${st.id}" calls ${t.name}, but neither the call's gets nor the step's rules say what happens when it fails or times out.`, at: `#process:${st.id}` });
    }

  // A service answers with several features: a call that names only the service can't say which one it depends on.
  for (const st of f.steps)
    for (const c of st.calls) {
      const t = c.to ? m.entities[c.to] : undefined;
      if (t?.kind !== "service" || t.address === f.service) continue;
      const answers = t.features.filter((a) => isDefaultLine(a) && ["http", "grpc"].includes((m.entities[a] as Feature).entry.protocol));
      if (answers.length > 1)
        gaps.push({ kind: "unnamed-feature", text: `Step "${st.id}" calls ${t.name} without saying which of its ${answers.length} features it reaches (${answers.slice(0, 5).join(", ")}${answers.length > 5 ? ", …" : ""}), so nobody changing one of them knows this feature depends on it.`, at: `#process:${st.id}` });
    }

  const outcome = f.outcome ?? [];
  // A change made in another service or outside system can't be rolled back with the feature's own data.
  for (const e of f.emits) {
    const t = m.entities[e.to] as Entity | undefined;
    if (!t || !needsEffect(t) || e.effect === "publish") continue;
    const at = [...new Set(e.calls.map((c) => c.step))];
    scenarios.push({ kind: "remote-change", text: `It ${e.label} at ${at.join(", ")}: check that a timeout or retry of that call doesn't ${e.effect} twice there, and say whether the change is undone when a later step fails.`, at: at[0] });
  }
  // Data flow: who makes each name a step or group takes in. A name made by an earlier step is a dependency to test.
  const nodeName = (id: string) => {
    const st = f.steps.find((x) => x.id === id);
    return st ? numbered(st) : f.groups.find((g) => g.id === id)?.title ?? id;
  };
  const fromName = (src: string, at?: string) =>
    src === "entry" ? "the entry" : src.startsWith("in:") ? (src.slice(3) === at ? "the group's in" : `the in of ${nodeName(src.slice(3))}`) : nodeName(src);
  const dataflow: string[] = [];
  for (const id of [...f.groups.map((g) => g.id), ...f.steps.map((st) => st.id)]) {
    const needs = f.dataflow.needs[id];
    if (!needs) continue;
    const at = f.steps.find((x) => x.id === id)?.group;
    dataflow.push(`${nodeName(id)} takes ${Object.entries(needs).map(([n, srcs]) => `${n} ← ${srcs.map((s) => fromName(s, at)).join(" or ") || "?"}`).join("; ")}`);
    if (!f.steps.some((x) => x.id === id)) continue;
    for (const [n, srcs] of Object.entries(needs))
      for (const s of srcs.filter((x) => x !== "entry" && !x.startsWith("in:")))
        scenarios.push({ kind: "dependency", text: `${nodeName(id)} depends on ${n} from ${nodeName(s)}: cover the case where ${nodeName(s)} has none.`, at: id });
  }
  for (const id of f.dataflow.unchecked) dataflow.push(`${nodeName(id)}: not checked, in or out is written as text`);
  // A group started with async: true runs on its own: its caller has gone on, so a failure there is nobody's unless written.
  for (const st of f.steps)
    for (const c of st.calls.filter((x) => x.async && x.group)) {
      const g = f.groups.find((x) => x.id === c.group);
      if (!g) continue;
      scenarios.push({ kind: "async", text: `${nodeName(st.id)} starts ${g.title} without waiting: cover what happens when it fails, since ${nodeName(st.id)} has already gone on (retries, logging, who notices).`, at: st.id });
      const inside = f.steps.filter((x) => x.group === g.id);
      const said = inside.some((x) => x.rules.some((r) => FAILURE.test(r)) || x.calls.some((y) => FAILURE.test(y.gets ?? "")));
      if (!said) gaps.push({ kind: "async-no-failure-path", text: `${g.title} is started with async: true, and none of its steps says what happens when it fails. Nobody waits for it, so say how a failure is retried, logged or noticed.`, at: `#process:${st.id}` });
    }
  // A call to anything else with async: true: the step has gone on, so a failure there is nobody's unless written.
  for (const st of f.steps)
    for (const c of st.calls.filter((x) => x.async && !x.group)) {
      const name = (c.to && m.entities[c.to]?.name) || c.ref;
      scenarios.push({ kind: "async", text: `${nodeName(st.id)} sends to ${name} without waiting: cover what happens when it fails, since ${nodeName(st.id)} has already gone on (retries, outbox, who notices).`, at: st.id });
      const said = FAILURE.test([...st.rules, st.does ?? "", c.gets ?? ""].join("\n"));
      if (!said) gaps.push({ kind: "async-no-failure-path", text: `${nodeName(st.id)} sends to ${name} with async: true, and nothing says what happens when that fails. Nobody waits for it, so say how a failure is retried, logged or noticed.`, at: `#process:${st.id}` });
    }
  for (const p of patterns) scenarios.push({ kind: "pattern", text: `${p.name} at ${p.at}: ${p.test}.` });
  // A parallel group: some of its steps can fail while the others succeed.
  for (const g of f.groups.filter((x) => x.parallel))
    scenarios.push({ kind: "parallel", text: `${g.title} runs ${g.steps.length} steps side by side: cover one failing while the others succeed, and what the group does then.`, at: g.id });
  for (const [k, v] of outcome) scenarios.push({ kind: "delivery", text: `${k}: ${v}` });
  if (f.entry.repeats && !outcome.some(([k]) => /idempot/i.test(k)))
    gaps.push({ kind: "no-idempotency", text: `A ${f.entry.badge} entry can be delivered more than once, and no idempotency key is declared (outcome.idempotency).` });

  // ---- Gaps in the design ----
  const template = [["summary", f.summary], ["service owner", s.owner], ["service runtime", s.runtime], ...f.steps.map((st) => [`step "${st.id}"`, st.does ?? ""])].filter(([, v]) => PLACEHOLDERS.test(v));
  if (template.length) gaps.push({ kind: "placeholder", text: `Still has text from npm run new in: ${template.map(([k]) => k).join(", ")}. check passes it on purpose; it is not finished.` });
  // Some formats (.proto) cannot declare errors; then the steps should say how it fails.
  if (f.entry.reply === "response" && !f.entry.errors.length && !f.steps.some((st) => FAILURE_WORDS.test(proseOf(st))))
    gaps.push({ kind: "no-errors", text: "Neither the contract nor any step says how it can fail, so callers are told nothing can." });
  const writes = f.emits.filter((e) => e.effect !== "publish");
  const publishes = f.emits.filter((e) => e.effect === "publish");
  // What a called function says about it counts too: converting a step to a function moves its rules there.
  const called = f.steps.flatMap((st) => st.calls.flatMap((c) => { const t = c.to ? m.entities[c.to] : undefined; return t?.kind === "function" ? t.steps : []; }));
  const atomic = [...f.steps, ...called].some((st) => ATOMIC_WORDS.test(proseOf(st)));
  // A cache write that is lost is refilled; a database row without its event (or the reverse) is not.
  const dbWrites = writes.filter((w) => (m.entities[w.to] as Entity | undefined)?.kind === "resource" && (m.entities[w.to] as { type?: string }).type === "database");
  if (dbWrites.length && publishes.length && !atomic) {
    const separate = dbWrites.some((w) => publishes.some((p) => w.calls.some((a) => p.calls.some((b) => a.step !== b.step))));
    if (separate)
      gaps.push({ kind: "dual-write", text: `It ${dbWrites.map((w) => w.label).join(", ")} and ${publishes.map((p) => p.label).join(", ")} in separate steps, and no step mentions an outbox or a shared transaction. A crash between them leaves one without the other.` });
  }
  for (const [code] of statusErrors)
      for (const st of stepsMentioning(code)) {
        const earlier = stepsBefore(f, st.id);
        const settled = (id: string) => f.steps.some((x) => x.id === id && x.rules.some((r) => UNDO_WORDS.test(r)));
        const before = writes.filter((w) => w.calls.some((c) => earlier.has(c.step) && !settled(c.step)));
        if (before.length) gaps.push({ kind: "left-behind", text: `${code} from "${st.id}" comes after the feature ${before.map((w) => w.label).join(", ")}. Say whether that is undone, expires, or is meant to stay.`, at: `#process:${st.id}` });
      }
  for (const st of f.steps) if (!st.does) gaps.push({ kind: "no-description", text: `Step "${st.id}" has no does: line.`, at: `#process:${st.id}` });
  // The last steps' out is the answer in words, which is fine. Anything else in free text is not followed by check.
  const loose = f.dataflow.unchecked;
  if (loose.length)
    gaps.push({ kind: "unchecked-payload", text: `${loose.length} step(s) or group(s) write in or out as free text (${loose.join(", ")}), so check cannot tell whether each step gets what it needs. Write them as lists, e.g. in: [ValidRequest].` });

  const callersOf = (target: Address) => Object.values(m.entities).flatMap((e) => {
    if (e.kind === "feature" || e.kind === "function")
      return e.steps.flatMap((st) =>
        st.calls.some((c) => c.to === target) ? [`${e.name} (${e.address}), step ${st.id}`]
        : st.calls.some((c) => c.to === f.service) ? [`${e.name} (${e.address}), step ${st.id}: calls the service without naming the feature, so it may not be this one`]
        : []);
    // A client reaches endpoints only, never a clock, a queue or a sender's webhook.
    if (e.kind === "client" && f.entry.reply === "response" && !f.entry.inProcess) return (e as Client).uses.some((u) => u.to === f.service) ? [`${e.name} (${e.address}), client app`] : [];
    return [];
  });
  const callers = callersOf(address);
  // Only calls that name this line count: a call to the service could reach any line.
  const named = (a: Address) => Object.values(m.entities).filter((e) => (e.kind === "feature" || e.kind === "function") && e.steps.some((st) => st.calls.some((c) => c.to === a))).length;
  const versions = (f.versions ?? []).map((v) => ({ address: v.address, version: v.version, status: v.status, sunset: v.sunset, callers: named(v.address) }));
  if (f.versions?.length > 1 && f.status === "live" && !f.sunset)
    gaps.push({ kind: "no-sunset", text: `This line is live next to ${f.versions.filter((v) => v.address !== address).map((v) => `v${v.major} (${v.status})`).join(", ")}, with no sunset date. Say when it stops, or that both lines stay.` });
  if ((f.status === "deprecated" || f.status === "live") && f.versions?.some((v) => v.status === "current" && v.address !== address)) {
    const n = named(address);
    if (n && f.status === "deprecated") gaps.push({ kind: "deprecated-has-callers", text: `This line is deprecated${f.sunset ? ` until ${f.sunset}` : ""}, and ${n} caller(s) in the registry still name it. Each needs a plan to move to the default line.` });
  }

  return {
    address, name: f.name, summary: f.summary, version: f.version, status: f.status, sunset: f.sunset, versions, file: `architecture/${f.source.file}`, ...codeOf(f.code), ...(f.tests?.length ? { tests: pathsOf(f.tests) } : {}),
    service: { address: s.address, name: s.name, owner: s.owner, runtime: s.runtime, repo: s.repo,
      ...(s.style ? { style: { name: STYLES[s.style].name, layers: s.layers.map((l) => ({ id: l.id, what: STYLES[s.style!].layers[l.id], ...codeOf(l.code) })), avoids: STYLES[s.style].avoids } } : {}) },
    entry: {
      label: f.entry.label, badge: f.entry.badge,
      rows: [...f.entry.rows, ...(f.entry.fn && !f.entry.inProcess ? [["Function", `${f.entry.fn.name}()`] as [string, string]] : []), ...(f.entry.fn?.rows ?? [])],
      input: f.entry.input.map((x) => `${x.name}: ${x.type}${x.rule ? ` (${x.rule})` : ""}`),
      output: f.entry.output.map((x) => `${x.name}: ${x.type}${x.rule ? ` (${x.rule})` : ""}`),
      errors: f.entry.errors, outcome,
    },
    steps, sideEffects: f.emits.map((e) => `${e.label} (${e.detail}) at ${e.calls.map((c) => c.step).join(", ")}`), dataflow, callers, patterns,
    scenarios, gaps,
    diagnostics: m.diagnostics.filter((d) => d.file === f.source.file),
  };
}

/** The brief as Markdown: paste it into a ticket, a pull request or an AI assistant's prompt. */
export function briefMarkdown(b: Brief): string {
  const out: string[] = [];
  const list = (title: string, items: string[], empty = "none") => out.push(`## ${title}`, "", ...(items.length ? items.map((x) => `- ${x}`) : [`_${empty}_`]), "");
  out.push(`# ${b.name} — \`${b.address}\` v${b.version}`, "", b.summary, "");
  const word = (s: string) => (s === "current" ? "default" : s);
  out.push(`- Status: ${word(b.status)}${b.sunset ? ` until ${b.sunset}` : ""}`);
  const where = loadedBy(b.address);
  if (where) out.push(`- Default line named in: \`architecture/${where}\`${isDefaultLine(b.address) ? " (this one)" : ""}`);
  if (b.versions.length > 1)
    out.push(`- Lines: ${b.versions.map((v) => `\`${v.address}\` ${v.version} ${word(v.status)}${v.sunset ? ` until ${v.sunset}` : ""}${v.address === b.address ? " (this one)" : ""}, ${v.callers} caller(s) name it`).join("; ")}`);
  if (b.code) out.push(`- ${b.status === "draft" ? "Planned source" : "Source"}: ${b.code.map((c) => `\`${c}\``).join(", ")}`);
  if (b.tests) out.push(`- ${b.status === "draft" ? "Planned tests" : "Tests"}: ${b.tests.map((c) => `\`${c}\``).join(", ")}`);
  out.push(`- File: \`${b.file}\``, `- Service: ${b.service.name} (\`${b.service.address}\`) · ${b.service.runtime} · owner ${b.service.owner}${b.service.repo ? ` · ${b.service.repo}` : ""}`, "");
  const placed = (code: string[] | undefined) => (code ? `: ${code.map((c) => `\`${c}\``).join(", ")}` : "");
  if (b.service.style) {
    const st = b.service.style;
    list(`Style of the service: ${st.name}`, [...st.layers.map((l) => `${l.id}, ${l.what}${placed(l.code)}`), `Keep apart: ${st.avoids.map(([x, y]) => `${x} does not use ${y}`).join("; ")}`]);
  }
  out.push(`## Entry: ${b.entry.badge} ${b.entry.label}`, "", ...b.entry.rows.map(([k, v]) => `- ${k}: ${v}`), "");
  list("Input", b.entry.input);
  list("Output", b.entry.output);
  if (b.entry.errors.length) list("Errors (from the contract)", b.entry.errors.map(([c, w]) => `${c}: ${w}`));
  if (b.entry.outcome.length) list("Outcome", b.entry.outcome.map(([k, v]) => `${k}: ${v}`));
  out.push("## Process", "");
  for (const st of b.steps) {
    out.push(`${st.number}. **${st.label}** \`${st.id}\`${st.group ? ` (in ${st.group})` : ""}${st.in || st.out ? ` · ${st.in ?? "–"} → ${st.out ?? "–"}` : ""}`);
    if (st.does) out.push(`   - ${st.does}`);
    for (const r of st.rules) out.push(`   - rule: ${r}`);
    for (const c of st.calls) out.push(`   - ${c}`);
    if (st.code) out.push(`   - ${b.status === "draft" ? "planned source" : "source"}: ${st.code.map((c) => `\`${c}\``).join(", ")}`);
    if (st.next.length) out.push(`   - next: ${st.next.join("; ")}`);
  }
  out.push("");
  if (b.patterns.length) {
    out.push("## Patterns (how the code is arranged)", "", "A guide for the builder. The code that puts the parts together, or picks one, may know them all. The registry does not check this: the project's review, tests and own tools do.", "");
    for (const p of b.patterns) {
      out.push(`- **${p.name}** at ${p.at}. Why: ${p.why}`);
      for (const r of p.roles) out.push(`   - ${r.role}, ${r.what}: ${r.names.map((n) => `${n.name}${n.code ? ` (${n.code.map((c) => `\`${c}\``).join(", ")})` : ""}`).join(", ")}`);
      for (const r of p.rules) out.push(`   - guide: ${r}`);
    }
    out.push("");
  }
  list("Data flow (who makes what each step takes in)", b.dataflow);
  list("Side effects", b.sideEffects);
  list("Called by", b.callers, "nothing in the registry calls it");
  list("What to check (acceptance criteria prompts)", b.scenarios.map((s) => `[${s.kind}] ${s.text}${s.at && !s.text.includes(s.at) ? ` (at ${s.at})` : ""}`));
  list("Gaps to resolve in review", b.gaps.map((g) => `[${g.kind}] ${g.text}`), "none found");
  if (b.diagnostics.length) list("Problems from check", b.diagnostics.map((d) => `${d.severity} line ${d.line}: ${d.message}`));
  return out.join("\n");
}

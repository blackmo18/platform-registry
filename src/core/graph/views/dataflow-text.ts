import type { Call, DataFlow, Group, Link, Step } from "@/core/model/types";

/**
 * Short sentences on how data moves through a group or a step, for the details box and the brief.
 * Built from the feature's data flow only: what each step takes in, who made it, and what it hands on.
 * Pure, and protocol-neutral: the entry is "the entry".
 */
export interface FlowText {
  /** "How it works": a few sentences. */
  how?: string;
  /** Rows of the details box, in place of the plain Takes in / Hands on. */
  takesIn?: string;
  handsOn?: string;
  /** The same facts, laid out for the details box: in, each step or call, out, and where it goes next. */
  ladder?: Ladder;
}

/** A step or group named in the ladder: its label, and the box it opens. */
export interface Ref {
  label: string;
  href?: string;
}

/** A payload name, coloured like the step kind that made it when a step in view made it. */
export interface Named {
  name: string;
  kind?: string;
  /** Muted words after it, e.g. "passed on". */
  note?: string;
}

/** Sync waits for the answer; async goes on, and nothing comes back. */
export type Mode = "sync" | "async";

export interface Ladder {
  /** The step's own kind, for the colour of its calls' marks. */
  kind?: string;
  in: { names: Named[]; from: Ref[]; note?: string };
  /** A group's steps, in order. */
  steps?: { ref: Ref; kind: string; takes: Named[]; makes: Named[]; mode: Mode }[];
  /** A step's calls, in the order they run. */
  calls?: { target: Ref; effect: string; as?: string; mode: Mode }[];
  out: { names: Named[]; to: Ref[]; note?: string };
  /** A group whose steps run side by side. */
  parallel?: boolean;
  /** Where it goes next: one arm per link, tried top to bottom. */
  next?: { on?: string; arms: { when: string; to: Ref; inOrder?: boolean }[] };
  /** Where it is reached from, when not called. */
  comesFrom: Ref[];
  chips: { tone: "async" | "parallel" | "final" | "fn" | "effect"; text: string }[];
}

interface Ctx {
  steps: Step[];
  groups: Group[];
  flow: Link[];
  dataflow: DataFlow;
  /** "4. Resolve school", or a group's title. */
  nameOf: (id: string) => string;
  /** A call to anything but a group: what it does there and to whom, e.g. { verb: "publish", name: "Student events" }. */
  callTo?: (st: Step, c: Call) => { verb: string; name: string };
  /** The details-box link to a step's or group's box. */
  hrefOf?: (id: string) => string | undefined;
}

/** "Publishes to Student events", from a call's verb and its target. */
const DOES: Record<string, string> = { publish: "Publishes to", read: "Reads from", create: "Creates in", update: "Updates", delete: "Deletes from", runs: "Runs", receive: "Calls", call: "Calls" };
const doing = (verb: string, name: string) => `${DOES[verb] ?? "Calls"} ${name}`;

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Who a name comes from, as read by `at`: a step, the group's in, or the entry. */
function from(c: Ctx, src: string, at?: string) {
  if (src === "entry") return "the entry";
  if (src.startsWith("in:")) {
    const g = src.slice(3);
    return g === at ? "the group's in" : `the in of ${c.nameOf(g)}`;
  }
  return c.nameOf(src);
}

/** "ValidRequest from the group's in, School from 4. Resolve school". */
function needs(c: Ctx, id: string, at?: string) {
  const n = c.dataflow.needs[id] ?? {};
  return Object.entries(n).map(([name, srcs]) => (srcs.length ? `${name} from ${list(srcs.map((s) => from(c, s, at)))}` : name));
}

/** Names a step makes: its out, less what it only passes on. */
const makes = (st: Step) => (st.out.names ?? []).filter((x) => !st.in.names?.includes(x));

const UNCHECKED = "Data flow not checked: its in or out is written as text.";

export function groupFlowText(c: Ctx, g: Group): FlowText {
  if (c.dataflow.unchecked.includes(g.id) || g.steps.some((s) => c.dataflow.unchecked.includes(s))) return { how: UNCHECKED };
  const parts: string[] = [];
  const calls = c.flow.filter((l) => l.call !== undefined && l.to === g.id);
  const callers = calls.map((l) => c.nameOf(l.from));
  const started = calls.some((l) => c.steps.find((s) => s.id === l.from)?.calls[l.call!]?.async);
  const ins = g.in.names ?? [];
  if (callers.length) parts.push(`${started ? "Started" : "Called"} by ${list(callers)}${ins.length ? ` with ${list(ins)}` : ""}${started ? ", without waiting" : ""}.`);
  else if (ins.length) parts.push(`Takes ${list(needs(c, g.id))}.`);
  for (const sid of g.steps) {
    const st = c.steps.find((s) => s.id === sid);
    if (!st) continue;
    const made = makes(st);
    const used = Object.keys(c.dataflow.needs[sid] ?? {});
    if (!made.length && !used.length) continue;
    parts.push(made.length ? `${c.nameOf(sid)} makes ${list(made)}${used.length ? ` from ${list(used)}` : ""}.` : `${c.nameOf(sid)} uses ${list(used)}.`);
  }
  const outs = Object.entries(g.sources);
  if (outs.length) parts.push(`It returns ${list(outs.map(([name, s]) => (s === "in" ? `${name} as it came in` : `${name} from ${c.nameOf(s)}`)))}.`);
  if (started) parts.push(`Nothing comes back: ${list(callers)} has already gone on, so a failure here is not seen there.`);
  if (g.parallel) parts.push(`Its ${g.steps.length} steps run side by side${ins.length ? `, each with ${list(ins)}` : ""}; the group is done when all have finished.`);
  // Who uses each parameter of the group.
  const users = (name: string) => g.steps.filter((s) => c.dataflow.needs[s]?.[name]?.includes(`in:${g.id}`)).map(c.nameOf);
  return {
    how: parts.join(" ") || undefined,
    takesIn: ins.length ? ins.map((n) => (users(n).length ? `${n} → used by ${list(users(n))}` : `${n} (used by no step)`)).join("; ") : undefined,
    handsOn: outs.length ? outs.map(([n, s]) => `${n} ← ${s === "in" ? "its in" : c.nameOf(s)}`).join("; ") : undefined,
  };
}

export function stepFlowText(c: Ctx, st: Step): FlowText {
  if (c.dataflow.unchecked.includes(st.id)) return { how: UNCHECKED };
  const parts: string[] = [];
  const got = needs(c, st.id, st.group);
  if (got.length) parts.push(`Needs ${list(got)}.`);
  const made = makes(st);
  const g = st.group ? c.groups.find((x) => x.id === st.group) : undefined;
  const returned = g ? Object.entries(g.sources).filter(([, s]) => s === st.id).map(([n]) => n) : [];
  if (made.length) parts.push(`Hands on ${list(made)}${returned.length ? `, ${returned.length === made.length ? "which" : `of which ${list(returned)}`} the group returns` : ""}.`);
  // A step right before it in order whose results it does not use: it runs after it, but does not depend on it.
  const sources = new Set(Object.values(c.dataflow.needs[st.id] ?? {}).flat());
  const before = c.flow.filter((l) => l.to === st.id && l.call === undefined && c.steps.some((s) => s.id === l.from) && !sources.has(l.from));
  for (const l of before)
    parts.push(l.when ? `Runs after ${c.nameOf(l.from)} when ${l.when}.` : l.otherwise ? `Runs after ${c.nameOf(l.from)} when none of its conditions hold (else).` : `Runs after ${c.nameOf(l.from)}, but uses nothing it makes.`);
  if (g?.parallel) {
    const others = g.steps.filter((s) => s !== st.id).map(c.nameOf);
    if (others.length) parts.push(`Runs side by side with ${list(others)}, so it uses nothing they make.`);
  }
  // What it calls: waited for, or started and left to run.
  for (const call of st.calls) {
    const cg = call.group ? c.groups.find((x) => x.id === call.group) : undefined;
    if (!cg) {
      const t = call.async && c.callTo?.(st, call);
      if (t) parts.push(`${doing(t.verb, t.name)} without waiting${call.gets ? ` (it answers ${call.gets}, but nobody waits for it)` : ""}.`);
      continue;
    }
    const back = cg.out.names ?? [];
    parts.push(call.async ? `Starts ${cg.title} in the background and goes on at once: nothing comes back from it.` : `Calls ${cg.title} and waits for it${back.length ? ` to hand back ${list(back)}` : ""}.`);
  }
  return {
    how: parts.join(" ") || undefined,
    takesIn: got.length ? got.map((x) => x.replace(" from ", " ← ")).join("; ") : undefined,
  };
}

/** "updates", "reads": a call's verb as the ladder says it. */
const EFFECT: Record<string, string> = { publish: "publishes", read: "reads", create: "creates", update: "updates", delete: "deletes", runs: "runs", receive: "calls", call: "calls" };

const refOf = (c: Ctx, id: string): Ref => ({ label: c.nameOf(id), href: c.hrefOf?.(id) });
const kindOf = (c: Ctx, id: string) => c.steps.find((s) => s.id === id)?.kind;
const modeOf = (st: Step): Mode => (st.calls.length && st.calls.every((x) => x.async) ? "async" : "sync");
/** A name a step takes, coloured by the step in `inside` that made it. */
const taken = (c: Ctx, id: string, inside: string[]): Named[] =>
  Object.entries(c.dataflow.needs[id] ?? {}).map(([name, srcs]) => {
    const maker = srcs.find((s) => inside.includes(s));
    return { name, kind: maker ? kindOf(c, maker) : undefined };
  });

/** Links out of `id` that are not calls, as the Next table's arms. */
function nextOf(c: Ctx, id: string, st?: Step): Ladder["next"] {
  const known = (x: string) => c.steps.some((s) => s.id === x) || c.groups.some((g) => g.id === x);
  const out = c.flow.filter((l) => l.from === id && l.call === undefined && known(l.to));
  const arms = out.map((l) => ({
    when: l.when ?? (l.otherwise || (l.implicit && out.some((o) => o.when)) ? "otherwise" : "always"),
    to: refOf(c, l.to),
    ...(l.implicit || (l.otherwise && st?.inOrder === l.to) ? { inOrder: true } : {}),
  }));
  // A branch with no else goes on in order when no condition holds: from its group, when it is the group's last.
  const ft = st?.fallthrough;
  if (ft && !arms.some((a) => a.when === "otherwise"))
    arms.push({ when: "otherwise", to: ft === "end" ? { label: "ends the process" } : ft === "return" ? { label: "back to the group's caller" } : refOf(c, ft), inOrder: true });
  return arms.length ? { on: st?.on, arms } : undefined;
}

const comesFromOf = (c: Ctx, id: string) =>
  c.flow.filter((l) => l.to === id && l.call === undefined && (c.steps.some((s) => s.id === l.from) || c.groups.some((g) => g.id === l.from))).map((l) => refOf(c, l.from));

export function groupLadder(c: Ctx, g: Group): Ladder | undefined {
  if (c.dataflow.unchecked.includes(g.id) || g.steps.some((s) => c.dataflow.unchecked.includes(s))) return undefined;
  const calls = c.flow.filter((l) => l.call !== undefined && l.to === g.id);
  const started = calls.some((l) => c.steps.find((s) => s.id === l.from)?.calls[l.call!]?.async);
  const callers = calls.map((l) => refOf(c, l.from));
  const comesFrom = comesFromOf(c, g.id);
  const steps = g.steps.flatMap((sid) => {
    const st = c.steps.find((s) => s.id === sid);
    return st ? [{ ref: refOf(c, sid), kind: st.kind, takes: taken(c, sid, g.steps), makes: makes(st).map((name) => ({ name, kind: st.kind })), mode: modeOf(st) }] : [];
  });
  const outs = Object.entries(g.sources).map(([name, s]) => ({ name, kind: s === "in" ? undefined : kindOf(c, s), ...(s === "in" ? { note: "as it came in" } : {}) }));
  const names = (g.in.names ?? []).map((name) => ({ name }));
  return {
    in: { names, from: callers.length ? callers : comesFrom, ...(started ? { note: "without waiting" } : {}) },
    steps,
    out: started
      ? { names: [], to: [], note: `nothing: ${list(callers.map((r) => r.label))} has gone on` }
      : { names: outs, to: callers, ...(!callers.length && outs.length ? { note: "handed on" } : {}) },
    ...(g.parallel ? { parallel: true } : {}),
    next: nextOf(c, g.id),
    comesFrom: callers.length ? comesFrom : [],
    chips: [
      ...(started ? [{ tone: "async" as const, text: "Async · nothing comes back" }] : []),
      ...(g.parallel ? [{ tone: "parallel" as const, text: "Parallel · all must finish" }] : []),
      ...(g.final ? [{ tone: "final" as const, text: "Final" }] : []),
      ...(g.swap?.same ? [{ tone: "fn" as const, text: "fn can replace it" }] : []),
    ],
  };
}

export function stepLadder(c: Ctx, st: Step): Ladder | undefined {
  if (c.dataflow.unchecked.includes(st.id)) return undefined;
  const n = c.dataflow.needs[st.id] ?? {};
  const fromIds = [...new Set(Object.values(n).flat())].filter((s) => s !== "entry" && !s.startsWith("in:"));
  const atEntry = Object.values(n).flat().includes("entry");
  const inGroup = Object.values(n).flat().some((s) => s === `in:${st.group}`);
  const g = st.group ? c.groups.find((x) => x.id === st.group) : undefined;
  const returned = new Set(g ? Object.entries(g.sources).filter(([, s]) => s === st.id).map(([x]) => x) : []);
  const passed = new Set(st.in.names ?? []);
  const calls = st.calls.map((x) => {
    const cg = x.group ? c.groups.find((y) => y.id === x.group) : undefined;
    if (cg) return { target: refOf(c, cg.id), effect: x.async ? "starts" : "calls", mode: (x.async ? "async" : "sync") as Mode };
    const t = c.callTo?.(st, x);
    return { target: { label: t?.name ?? x.ref }, effect: EFFECT[t?.verb ?? "call"] ?? "calls", ...(st.on === x.id ? { as: x.id } : {}), mode: (x.async ? "async" : "sync") as Mode };
  });
  return {
    kind: st.kind,
    in: {
      names: Object.keys(n).map((name) => ({ name })),
      from: fromIds.map((s) => refOf(c, s)),
      ...(atEntry ? { note: "from the entry" } : inGroup ? { note: "from the group's in" } : {}),
    },
    ...(calls.length ? { calls } : {}),
    out: {
      names: (st.out.names ?? []).map((name) => ({
        name, ...(passed.has(name) ? { note: "passed on" } : { kind: st.kind }), ...(returned.has(name) ? { note: passed.has(name) ? "passed on · the group returns it" : "the group returns it" } : {}),
      })),
      to: [],
    },
    next: nextOf(c, st.id, st),
    comesFrom: comesFromOf(c, st.id),
    chips: [...(g?.parallel ? [{ tone: "parallel" as const, text: "Runs side by side" }] : [])],
  };
}

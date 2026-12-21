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

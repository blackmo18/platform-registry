import { closest } from "../text";
import type { DataFlow, Diagnostic, FlowNode, Group, Link, Step } from "./types";

/**
 * The process flow of a feature: which step or group runs after which, and whether what each one takes
 * in is handed to it. Pure: positions and reporting come from the caller.
 *
 * - With no `next:`, a node flows to the item after it: the next step in its group, or, from a group's
 *   last step, out of the group. A group, or a step outside any group, flows to the next item in
 *   `processes`. The last item ends the process.
 * - `next:` replaces that with its own links, or `end`.
 * - A step starts a group by calling it (`calls: - to: <group id>`), like a function: the group runs, hands
 *   its `out` back to the step, and the step goes on. With `async: true` the step starts it and goes on at
 *   once: nothing comes back. A called group is not in the order of the process,
 *   and nothing links out of it. A `next:` never names a group.
 * - A branch (`next: when`) without an `else` arm also goes on to the item after it when no condition holds.
 * - A reply ends the request: a `response` step without `next:` hands nothing on in order.
 * - A group is a block, like a function. With `in:` its steps see only what it takes in (its
 *   parameters). With `out:` what goes on after it is what was there before it, plus what it hands on
 *   (its return value); what its steps made along the way stays inside. Without them it is see-through.
 */

type Position = { file: string; line: number; col: number };
type Report = (d: Omit<Diagnostic, "severity" | "group"> & Partial<Pick<Diagnostic, "severity" | "group">>) => void;

export interface FlowContext {
  /** Top-level items of `processes`, in order: step ids and group ids. */
  items: string[];
  groups: Group[];
  steps: Step[];
  /** What the entry hands the first item: request or message, and its field names. */
  entry: string[];
  /** Where a node, or a key of it, is written. */
  at: (node: string, ...path: (string | number)[]) => Position;
  report: Report;
  /** Warn on in/out written as text: the line is not archived. */
  live?: boolean;
}

/** Written links that all have a `when` (a branch with no else): when none applies, the item after it runs. */
const continues = (n: FlowNode) => !n.next || (n.next !== "end" && n.next.every((l) => !!l.when));
/** A reply ends the request: a response step with nothing written goes nowhere in order. */
export const replies = (n: FlowNode) => !n.next && (n as Partial<Step>).kind === "response";
/** Does not go on to the item after it: it jumps, ends, or replies. */
const stops = (n: FlowNode) => replies(n) || (!!n.next && !continues(n));

/** Every link of the process: written ones, calls to groups, and the ones implied by the order of the list. */
export function flowOf(items: string[], groups: Group[], steps: Step[]): Link[] {
  const links: Link[] = [];
  const groupOf = new Map(groups.map((g) => [g.id, g]));
  const written = (n: FlowNode) => {
    if (n.next === "end") return true;
    if (!n.next) return replies(n);
    for (const l of n.next) links.push({ from: n.id, to: l.to, when: l.when, ...(l.otherwise ? { otherwise: true as const } : {}), pass: l.pass, implicit: false });
    return !continues(n);
  };
  for (const st of steps) st.calls.forEach((c, j) => c.group && links.push({ from: st.id, to: c.group, call: j, implicit: false }));
  // A called group runs like a function: it is not in the order of the process.
  const called = new Set(links.filter((l) => l.call !== undefined).map((l) => l.to));
  const chain = items.filter((id) => !called.has(id));
  chain.forEach((id, i) => {
    const g = groupOf.get(id);
    const node = g ?? steps.find((s) => s.id === id)!;
    // A group whose last step leaves with its own next: never finishes, so it hands nothing on in order.
    const last = g ? steps.find((s) => s.id === g.steps.at(-1)) : undefined;
    if (!written(node) && chain[i + 1] && !(last && stops(last))) links.push({ from: id, to: chain[i + 1], implicit: true });
  });
  for (const g of groups) {
    // Inside a group: each step flows to the next one; the last one hands back to the group.
    // A parallel group's steps run side by side, so none flows to another.
    if (g.parallel) continue;
    g.steps.forEach((sid, k) => {
      const st = steps.find((s) => s.id === sid)!;
      if (!written(st) && g.steps[k + 1]) links.push({ from: sid, to: g.steps[k + 1], implicit: true });
    });
  }
  return links;
}

/** A set of payload names, or "anything" when an unchecked (free-text) out lies on the way. */
type Avail = Set<string> | "any";
const meet = (a: Avail | undefined, b: Avail): Avail => (a === undefined ? b : a === "any" ? b : b === "any" ? a : new Set([...a].filter((x) => b.has(x))));
const join = (a: Avail, add: Avail | string[]): Avail => (a === "any" || add === "any" ? "any" : new Set([...a, ...add]));
const has = (a: Avail | undefined, name: string) => a === "any" || !!a?.has(name);
const same = (a: Avail | undefined, b: Avail) => a !== undefined && (a === "any" ? b === "any" : b !== "any" && a.size === b.size && [...a].every((x) => b.has(x)));
const show = (a: Avail | undefined) => (a === "any" ? "anything" : a?.size ? [...a].join(", ") : "nothing");

/**
 * Where each name comes from at a point of the flow: the ids that made it (a step, `in:<group>` for a
 * group's parameter, `entry` for the request or message). `any` when a free-text out lies on the way.
 */
type Prov = { m: Map<string, Set<string>>; any: boolean };
const provMeet = (a: Prov | undefined, b: Prov): Prov => {
  if (!a) return b;
  const m = new Map<string, Set<string>>();
  for (const [k, v] of a.m) if (b.m.has(k) || b.any) m.set(k, new Set([...v, ...(b.m.get(k) ?? [])]));
  if (a.any) for (const [k, v] of b.m) if (!m.has(k)) m.set(k, new Set(v));
  return { m, any: a.any && b.any };
};
const provKey = (p: Prov | undefined) => (p ? `${p.any}|${[...p.m].map(([k, v]) => `${k}:${[...v].sort().join(",")}`).sort().join(";")}` : "");

/**
 * Checks the flow: links point at real nodes, every node is reached, and what each one takes in is handed
 * to it. Returns where each name a step or group takes in comes from.
 */
export function checkFlow(c: FlowContext, flow: Link[]): DataFlow {
  const { groups, steps, report, at } = c;
  const nodes = new Map<string, FlowNode>([...groups.map((g): [string, FlowNode] => [g.id, g]), ...steps.map((s): [string, FlowNode] => [s.id, s])]);
  const ids = [...nodes.keys()];
  const groupOf = new Map(groups.map((g) => [g.id, g]));
  const stepGroup = new Map(steps.filter((s) => s.group).map((s) => [s.id, s.group!]));
  const label = (id: string) => (groupOf.has(id) ? `group "${id}"` : `step "${id}"`);

  // Ids: unique across steps and groups.
  const seen = new Set<string>();
  for (const id of [...groups.map((g) => g.id), ...steps.map((s) => s.id)]) {
    if (seen.has(id)) report({ ...at(id, "id"), message: `Id "${id}" is used by more than one step or group in this feature.`, hint: "Steps and groups share one set of ids, so next: can name either. Rename one of them." });
    seen.add(id);
  }

  /** Where a link is written: its `next:` entry, or the call that starts the group. */
  const where = (l: Link) => {
    if (l.call !== undefined) return at(l.from, "calls", l.call, "to");
    const n = nodes.get(l.from)!;
    const i = n.next !== "end" && n.next ? n.next.findIndex((x) => x.to === l.to) : -1;
    return at(l.from, "next", Math.max(i, 0), "to");
  };

  // Links point at a step of this feature. A group is called, not linked to.
  const links = flow.filter((l) => {
    if (!nodes.has(l.to)) {
      const guess = closest(l.to, ids);
      report({ ...where(l), message: `${label(l.from)} goes next to "${l.to}", which is no step or group of this feature.`, hint: guess ? `Did you mean "${guess}"?` : `Ids: ${ids.join(", ")}.` });
      return false;
    }
    if (l.call === undefined && !l.implicit && groupOf.has(l.to)) {
      report({ ...where(l), message: `${label(l.from)} goes next to ${label(l.to)}: a group is called, not linked to.`, hint: `Remove this link and add "calls: - to: ${l.to}" to the step that starts it.` });
      return false;
    }
    return true;
  });

  // A called group is a function: it runs and returns, so nothing in it links out.
  const calledGroups = new Set(links.filter((l) => l.call !== undefined).map((l) => l.to));
  for (const l of links) {
    const g = stepGroup.get(l.from);
    if (l.implicit || l.call !== undefined || !g || !calledGroups.has(g) || stepGroup.get(l.to) === g) continue;
    report({ ...where(l), message: `${label(l.from)} is in group "${g}", which is called like a function, but it links out to ${label(l.to)}.`, hint: "A called group returns to the step that called it. Link from that step instead." });
  }

  // The graph the data moves through. A group has an entry (its id) and an exit, where its links leave from.
  const exit = (g: string) => `${g}#exit`;
  const edges: { from: string; to: string; pass?: string[]; link?: Link; call?: boolean }[] = [];
  for (const l of links) edges.push({ from: groupOf.has(l.from) ? exit(l.from) : l.from, to: l.to, pass: l.implicit ? undefined : l.pass, link: l, call: l.call !== undefined });
  for (const g of groups) {
    // A parallel group starts every step with its parameters, and is done when all are.
    if (g.parallel) {
      for (const sid of g.steps) edges.push({ from: g.id, to: sid, pass: g.in.names }, { from: sid, to: exit(g.id) });
      continue;
    }
    // A group with in: hands its first step only its parameters.
    if (g.steps.length) edges.push({ from: g.id, to: g.steps[0], pass: g.in.names });
    const last = steps.find((s) => s.id === g.steps.at(-1));
    if (last && !(last.next && !continues(last))) edges.push({ from: last.id, to: exit(g.id) });
  }
  /** Whether `to` can be reached from `from` without running `avoid`. */
  const skips = (from: string, to: string, avoid: string) => {
    const seenNodes = new Set([from]);
    const queue = [from];
    while (queue.length) {
      const n = queue.shift()!;
      if (n === to) return true;
      for (const e of edges) if (e.from === n && e.to !== avoid && !seenNodes.has(e.to)) {
        seenNodes.add(e.to);
        queue.push(e.to);
      }
    }
    return false;
  };
  const outs = (id: string): Avail | string[] => {
    if (id.endsWith("#exit")) {
      const g = groupOf.get(id.slice(0, -5))!;
      return g.out.text ? "any" : [];
    }
    if (groupOf.has(id)) return [];
    const s = nodes.get(id) as Step;
    return join(s.out.names ? new Set(s.out.names) : s.out.text ? "any" : new Set(), returned(s));
  };
  /** What the groups a step calls hand back to it. An async call hands back nothing. */
  function returned(s: Step): Avail {
    let got: Avail = new Set();
    for (const call of s.calls ?? []) {
      const g = call.group ? groupOf.get(call.group) : undefined;
      if (g && !call.async) got = join(got, g.out.names ?? (g.out.text ? "any" : []));
    }
    return got;
  }

  // No loops: a step or group may not lead back to itself. Each loop is reported once, at the written link
  // that closes it, e.g. "get-additional-data → check-duplicate → get-additional-data".
  const state = new Map<string, "open" | "done">();
  const path: { id: string; via?: (typeof edges)[number] }[] = [];
  const named = (id: string) => id.replace(/#exit$/, "");
  const visit = (id: string) => {
    state.set(id, "open");
    path.push({ id });
    for (const e of edges.filter((x) => x.from === id)) {
      path[path.length - 1].via = e;
      if (state.get(e.to) === "open") {
        const loop = path.slice(path.findIndex((p) => p.id === e.to));
        // Said at the level written: a step inside a group on the loop is shown as its group.
        const onLoop = new Set(loop.map((p) => named(p.id)));
        const shown = (x: string) => (stepGroup.has(x) && onLoop.has(stepGroup.get(x)!) ? stepGroup.get(x)! : named(x));
        const ids = [...loop.map((p) => shown(p.id)).filter((x, i, all) => x !== all[i - 1]), shown(e.to)];
        // Blame a written link of the loop: the last one, which is the one that goes back.
        const back = [...loop].reverse().map((p) => p.via!).find((x) => x.link && !x.link.implicit) ?? e;
        const l = back.link;
        const from = l?.from ?? named(id);
        report({ ...(l ? where(l) : at(from, "next")), message: `The process loops: ${ids.join(" → ")}.`, hint: "A step or group may not lead back to itself. Describe a retry in the step's rules or in outcome:, or link forward to a new step." });
      } else if (!state.has(e.to)) visit(e.to);
    }
    path.pop();
    state.set(id, "done");
  };
  for (const id of [c.items[0], ...ids]) if (id && !state.has(id)) visit(id);

  // Reachable from the first item.
  const start = c.items[0];
  const reached = new Set<string>([start]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const e of edges)
      if (reached.has(e.from) && !reached.has(e.to)) {
        reached.add(e.to);
        grew = true;
      }
  }
  // A branch may lead straight to a step of a group: the group is reached with it.
  for (const id of ids) if (!reached.has(id) && !groupOf.get(id)?.steps.some((s) => reached.has(s))) report({ ...at(id), message: `${label(id)} is never reached: nothing before it goes to it.`, hint: "Add it to an earlier step's next:, call it from a step, or remove the next: that skips it." });

  // What is available at each node: the entry's payload, then everything handed on along every path to it.
  const availIn = new Map<string, Avail>([[start, new Set(c.entry)]]);
  const availOut = (id: string): Avail | undefined => {
    // A group with out: returns: what was there before it, plus what it hands on.
    const g = id.endsWith("#exit") ? groupOf.get(id.slice(0, -5)) : undefined;
    if (g?.out.names) {
      const before = availIn.get(g.id);
      return before === undefined ? undefined : join(before, g.out.names);
    }
    // A parallel group without out: has what was there before it, plus what each of its steps made.
    if (g?.parallel) {
      const before = availIn.get(g.id);
      return before === undefined ? undefined : g.steps.reduce((acc: Avail, sid) => join(acc, outs(sid)), before);
    }
    const a = availIn.get(id);
    return a === undefined ? undefined : join(a, outs(id));
  };
  for (let changed = true, rounds = 0; changed && rounds < 50; rounds++) {
    changed = false;
    for (const target of new Set(edges.map((e) => e.to))) {
      let a: Avail | undefined = target === start ? new Set(c.entry) : undefined;
      for (const e of edges.filter((x) => x.to === target)) {
        // A call happens during the step: the group gets what the step has when it starts.
        const from = e.call ? availIn.get(e.from) : availOut(e.from);
        if (from === undefined) continue;
        a = meet(a, e.pass ? new Set(e.pass) : from);
      }
      if (a !== undefined && !same(availIn.get(target), a)) {
        availIn.set(target, a);
        changed = true;
      }
    }
  }

  /** How to hand a name to a node that lacks it. Inside a group with in:, what the group doesn't take in stays outside. */
  const missingHint = (id: string, name: string, a: Avail) => {
    const g = groupOf.get(stepGroup.get(id) ?? "");
    const here = `Available here: ${show(a)}.`;
    if (!g?.in.names || g.in.names.includes(name)) return `${here} Add ${name} to an earlier out:, or to the pass: of the link that comes here.`;
    const outside = has(availIn.get(g.id), name);
    return `${here} Its steps see only what group "${g.id}" takes in: add ${name} to the group's in:${outside ? "" : `, and to an out: before the group, since nothing hands it to the group yet`}.`;
  };
  for (const [id, n] of nodes) {
    // What a node takes in is handed to it on every path.
    for (const name of n.in.names ?? []) {
      const a = availIn.get(id);
      if (a !== undefined && !has(a, name))
        report({ ...at(id, "in"), message: `${label(id)} takes in ${name}, but not every path to it hands that on.`, hint: missingHint(id, name, a) });
    }
    // A group returns each name of its out from the step it names, which runs on every path through it, or from its own in.
    const g = groupOf.get(id);
    for (const [name, from] of Object.entries(g?.sources ?? {})) {
      const spot = at(id, "out", name);
      if (from === "in") {
        if (g!.in.names && !g!.in.names.includes(name))
          report({ ...spot, message: `group "${id}" returns ${name} from its in, but its in does not take ${name}.`, hint: `Its in: ${g!.in.names.join(", ") || "nothing"}. Add ${name} to it, or name the step that puts it out.` });
        continue;
      }
      if (!g!.steps.includes(from)) {
        const guess = closest(from, g!.steps);
        report({ ...spot, message: `group "${id}" returns ${name} from "${from}", which is no step of this group.`, hint: guess ? `Did you mean "${guess}"? Its steps: ${g!.steps.join(", ")}.` : `Its steps: ${g!.steps.join(", ")}, or in.` });
        continue;
      }
      const made = nodes.get(from)!.out;
      if (made.names && !made.names.includes(name))
        report({ ...spot, message: `group "${id}" returns ${name} from step "${from}", which does not put it out.`, hint: `"${from}" puts out: ${made.names.join(", ") || "nothing"}. Add ${name} to its out:, or name another step.` });
      else if (!g!.parallel && skips(g!.id, exit(g!.id), from))
        report({ ...spot, message: `group "${id}" returns ${name} from step "${from}", but a path through the group skips that step.`, hint: `On that path nothing makes ${name}. Make every path through the group run "${from}", or put ${name} out on the other path too and return it from a step both paths run.` });
    }
  }

  // A link passes only what its sender has, and only what its receiver takes in.
  for (const e of edges.filter((x) => x.link && x.pass)) {
    const l = e.link!;
    const n = nodes.get(l.from)!;
    const i = n.next !== "end" && n.next ? n.next.findIndex((x) => x.to === l.to) : 0;
    const spot = at(l.from, "next", i, "pass");
    const have = availOut(e.from);
    const takes = nodes.get(l.to)!.in.names;
    for (const name of l.pass!) {
      if (have !== undefined && !has(have, name)) report({ ...spot, message: `${label(l.from)} passes ${name} to "${l.to}", but it doesn't have it.`, hint: `It has: ${show(have)}.` });
      if (takes && !takes.includes(name)) report({ ...spot, message: `${label(l.from)} passes ${name} to "${l.to}", which doesn't take it in.`, hint: `"${l.to}" takes in: ${takes.join(", ") || "nothing"}. Add ${name} to its in:, or drop it from pass:.` });
    }
  }

  // Something handed on that nothing after it takes in (the last steps' results are the reply, so they are fine).
  const after = (from: string) => {
    const out = new Set<string>();
    const todo = edges.filter((e) => e.from === from).map((e) => e.to);
    while (todo.length) {
      const id = todo.pop()!;
      if (out.has(id)) continue;
      out.add(id);
      todo.push(...edges.filter((e) => e.from === id).map((e) => e.to));
    }
    return out;
  };
  for (const [id, n] of nodes) {
    if (!n.out.names) continue;
    const src = groupOf.has(id) ? exit(id) : id;
    const later = after(src);
    if (![...later].some((x) => nodes.has(x))) continue;
    const used = new Set([...later].flatMap((x) => [...(nodes.get(x)?.in.names ?? []), ...(groupOf.get(x.replace(/#exit$/, ""))?.out.names ?? [])]));
    for (const e of edges) if (e.pass && (later.has(e.from) || e.from === src)) e.pass.forEach((p) => used.add(p));
    const enclosing = stepGroup.get(id);
    if (enclosing) (groupOf.get(enclosing)?.out.names ?? []).forEach((p) => used.add(p));
    for (const name of n.out.names) if (!used.has(name)) report({ ...at(id, "out"), severity: "warning", message: `${label(id)} hands on ${name}, which nothing after it takes in.`, hint: "Add it to a later in:, or drop it from out:." });
  }

  // A group's in that nothing takes in: its steps, the groups they call, its own out, or, when it has no out:, what comes after it.
  if (c.live !== false)
    for (const g of groups) {
      const reach = new Set([g.id]);
      const todo = [g.id];
      while (todo.length) {
        const from = todo.pop()!;
        if (from === exit(g.id) && g.out.names) continue;
        for (const e of edges) if (e.from === from && !reach.has(e.to)) {
          reach.add(e.to);
          todo.push(e.to);
        }
      }
      reach.delete(g.id);
      const takers = [...reach].flatMap((x) => (nodes.has(x) ? [nodes.get(x)!] : []));
      // Text can't be followed, so it may be what uses the name.
      if (takers.some((x) => x.in.text !== undefined)) continue;
      const used = new Set([...takers.flatMap((x) => x.in.names ?? []), ...Object.entries(g.sources).flatMap(([name, from]) => (from === "in" ? [name] : []))]);
      for (const name of g.in.names ?? [])
        if (!used.has(name)) report({ ...at(g.id, "in"), severity: "warning", message: `group "${g.id}" takes in ${name}, which none of its steps takes in.`, hint: `Add ${name} to the in: of the step that uses it, or drop it from the group's in:.` });
    }

  // A group called async while it has an out: nobody gets it.
  for (const st of steps)
    st.calls.forEach((call, j) => {
      const g = call.group ? groupOf.get(call.group) : undefined;
      if (g && call.async && (g.out.names?.length || g.out.text))
        report({ ...at(st.id, "calls", j), severity: "warning", message: `step "${st.id}" starts group "${g.id}" with async: true, so nothing comes back, but the group hands on ${g.out.names?.join(", ") ?? g.out.text}.`, hint: "Remove out: from the group, or call it without async: true to wait for it." });
    });

  // in/out as text is a note: nothing after it can be checked. The last steps' out is the reply, so text is fine there.
  const unchecked: string[] = [];
  for (const [id, n] of nodes) {
    const src = groupOf.has(id) ? exit(id) : id;
    const ends = ![...after(src)].some((x) => nodes.has(x));
    const textIn = n.in.text !== undefined;
    const textOut = n.out.text !== undefined && !ends;
    if (!textIn && !textOut) continue;
    unchecked.push(id);
    if (!c.live) continue;
    const key = textIn ? "in" : "out";
    const said = (textIn ? n.in.text : n.out.text)!;
    report({
      ...at(id, key), severity: "warning", group: "Consistency",
      message: `${label(id)} writes its ${key} as text ("${said}"), so check can't follow what it ${textIn ? "takes in" : "hands on"}.`,
      hint: `Write it as a list of payload names, e.g. ${key}: [${pascal(said)}].${textIn && textOut ? " Its out is text too." : ""}`,
    });
  }

  // Where each name comes from: the same paths as above, with the ids that made each name.
  const provIn = new Map<string, Prov>();
  const entryProv = (): Prov => ({ m: new Map(c.entry.map((x) => [x, new Set(["entry"])])), any: false });
  const provOut = (id: string): Prov | undefined => {
    const g = id.endsWith("#exit") ? groupOf.get(id.slice(0, -5)) : undefined;
    if (g?.out.names) {
      const before = provIn.get(g.id);
      if (!before) return undefined;
      const m = new Map(before.m);
      for (const name of g.out.names) {
        const from = g.sources[name];
        m.set(name, from && from !== "in" ? new Set([from]) : new Set(before.m.get(name) ?? []));
      }
      return { m, any: before.any };
    }
    const a = provIn.get(id);
    if (!a) return undefined;
    if (g) return { m: new Map(a.m), any: a.any || !!g.out.text };
    if (groupOf.has(id)) return { m: new Map(a.m), any: a.any };
    const s = nodes.get(id) as Step;
    const m = new Map(a.m);
    // A name a step takes in and hands on again keeps who made it.
    for (const name of s.out.names ?? []) if (!(s.in.names?.includes(name) && m.has(name))) m.set(name, new Set([id]));
    const back = returned(s);
    if (back !== "any") for (const name of back) m.set(name, new Set([id]));
    return { m, any: a.any || !!s.out.text || back === "any" };
  };
  for (let changed = true, rounds = 0; changed && rounds < 50; rounds++) {
    changed = false;
    for (const target of new Set([start, ...edges.map((e) => e.to)])) {
      let p: Prov | undefined = target === start ? entryProv() : undefined;
      for (const e of edges.filter((x) => x.to === target)) {
        const from = e.call ? provIn.get(e.from) : provOut(e.from);
        if (!from) continue;
        let got = from;
        if (e.pass) {
          // A group hands its first step its parameters; a link with pass: only those names.
          const own = groupOf.has(e.from) && e.to === groupOf.get(e.from)!.steps[0];
          got = { m: new Map(e.pass.map((x) => [x, own ? new Set([`in:${e.from}`]) : new Set(from.m.get(x) ?? [])])), any: false };
        }
        p = provMeet(p, got);
      }
      if (p && provKey(provIn.get(target)) !== provKey(p)) {
        provIn.set(target, p);
        changed = true;
      }
    }
  }
  const needs: DataFlow["needs"] = {};
  for (const [id, n] of nodes) {
    const p = provIn.get(id);
    if (!p || !n.in.names?.length) continue;
    needs[id] = Object.fromEntries(n.in.names.map((name) => [name, [...(p.m.get(name) ?? [])]]));
  }
  return { needs, unchecked };
}

/** "valid request" → ValidRequest: a payload name to suggest for text. */
const pascal = (text: string) => text.replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").filter(Boolean).slice(0, 4).map((w) => w[0].toUpperCase() + w.slice(1)).join("") || "Name";

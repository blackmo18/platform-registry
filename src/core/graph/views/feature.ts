import { lineKey, lineName } from "../../versions";
import { callVerb, consumedBy, emitsOf } from "../../model/effects";
import { replies } from "@/core/model/flow";
import type { Field, Call, Entity, Feature, FlowNode, FunctionEntity, Group, Link, Model, Payload, Resource, Step } from "../../model/types";
import { numbered } from "../../model/types";
import { PATTERNS } from "../../patterns";
import { exportCommand, swapCallSnippet, swapSnippet } from "../../commands";
import { urlOf } from "../../urls";
import { nodeId } from "../ids";
import { chipOf, codeInfo, patternRows, entryVariant, featureInfo, infoOf, missingInfo, reachOf, REACH_ORDER, sourceOf, subOf, variantOf } from "../info";
import type { Info, NodeData, Reach } from "../types";
import { groupFlowText, groupLadder, stepFlowText, stepLadder, type FlowText } from "./dataflow-text";
import { calledRows, calledSub, callParts, cell } from "./calls";
import { chainAbove, chainCalls, chainKid, depOfCard } from "./providers";
import { depId } from "./shared";

/**
 * Everything the feature tree shows, without positions. The tree is laid out by `layoutFeatureTree`,
 * which also runs in the browser, so folding a branch re-lays the tree without a server round trip.
 */
/**
 * Which column a step's call sits in, by distance from the service: 1 is code inside it (its own and its
 * libraries' functions, its other features), 2 the data stores it reads and writes, 3 everything beyond it.
 */
export type Tier = 1 | 2 | 3;
export function tierOf(t: Entity | null | undefined, service?: string): Tier {
  if (t?.kind === "feature" && t.service === service) return 1;
  if (t?.kind === "function") return reachOf(t) === "service" || reachOf(t) === "library" ? 1 : 3;
  if (t?.kind === "resource" && ((t as Resource).type === "database" || (t as Resource).type === "cache")) return 2;
  return 3;
}

export interface FeatureSpec {
  root: { id: string; data: NodeData };
  /** Left of the feature: Entry (with its request, response and errors) and Dependencies. */
  left: Branch[];
  /** The function that runs the feature (`entry.fn`), next to it: Entry, when it has an endpoint, and the code that calls it. */
  fn?: { id: string; data: NodeData; entry?: Branch; kids: Kid[] };
  /**
   * Right of the feature: the process, one row per step, and one card per dependency its steps use.
   * Each step lists the cards it uses, with the verb its line shows when lit (read, write, publish, call, runs).
   */
  process: {
    id: string; data: NodeData;
    /** Group boxes, by group id. Steps name the group they sit in; steps in none share a plain box. */
    groups: { id: string; boxId: string; data: NodeData }[];
    steps: { id: string; group?: string; data: NodeData; uses: Use[] }[];
    /**
     * The flow, between step and box node ids. Written `next:` links are drawn and move their target a
     * column right; the default order (implicit) is not drawn and keeps the next item in its column.
     */
    links: FlowLine[];
    targets: Target[];
    /** Platform and service cards that hold others: they start folded. */
    folded: string[];
    /** The platform or service card in front of a card, beside the steps and under Dependencies. */
    before: Record<string, string>;
  };
  aliases: Record<string, string>;
  focus: Record<string, string[]>;
}

/** One dependency the process uses, drawn once however many steps use it. */
export interface Target {
  id: string;
  data: NodeData;
  /** Function cards are boxed by the level that may use them. */
  lane?: Reach;
  tier: Tier;
  /** The platform or service card this one is behind: step → platform → service → feature. */
  parent?: string;
  /** Its second line under Dependencies, where the steps are left out. */
  brief?: string;
}

/** A written link of the process: `when` always shows on the line ("else" for the else arm), `pass` when the line is lit. */
export interface FlowLine {
  from: string;
  to: string;
  when?: string;
  pass?: string[];
  implicit?: boolean;
  /** An implicit link a branch with no else falls through to: drawn, labelled "otherwise", but it doesn't move its target. */
  fallthrough?: boolean;
  /** Drawn, but keeps its target where the order of the list puts it: a fall-through, or an else arm to the item below. */
  stay?: boolean;
}

/** A payload as one line: the free text, or the names. */
export const said = (p: Payload) => p.text ?? p.names?.join(", ");
const inOut = (n: FlowNode) => (said(n.in) || said(n.out) ? `${said(n.in) ?? "…"} → ${said(n.out) ?? "…"}` : undefined);

/** A step's line to a target, and what the step does with it. */
export interface Use {
  target: string;
  verb: string;
}

export interface Branch {
  id: string;
  data: NodeData;
  kids: Kid[];
}

/** A box under a branch, with the boxes that hang off it: a function's endpoint, an endpoint's request, response and errors. */
export interface Kid {
  id: string;
  data: NodeData;
  /** Function cards are boxed by the level that may use them. */
  lane?: Reach;
  kids?: Omit<Kid, "lane">[];
  /** A platform or service card: what hangs off it folds. */
  folds?: boolean;
}

const branch = (label: string, count: number, left: boolean, title: string): NodeData => ({ variant: "branch", label, branch: true, count, left, info: { variant: "branch", title, description: "Click the box to highlight what it connects. Use the round button to fold or unfold it." } });

/** The features and functions whose steps run this feature directly, one box each. */
function callersOf(m: Model, f: Feature): Kid[] {
  return Object.values(m.entities).flatMap((e): Kid[] => {
    if ((e.kind !== "feature" && e.kind !== "function") || (e.kind === "feature" && e.status === "archived")) return [];
    const steps = e.steps.filter((st) => st.calls.some((c) => c.inProcess && c.to === f.address));
    if (!steps.length) return [];
    const service = e.kind === "feature" ? e.service : e.owner;
    const at = `${steps.length === 1 ? "step" : "steps"} ${steps.map((st) => st.number).join(", ")}`;
    return [{
      id: nodeId.caller(e.address),
      data: {
        variant: e.kind, label: e.kind === "feature" ? lineName(e) : e.name, sub: [service === f.service ? "" : m.entities[service]?.name ?? service, `calls it at ${at}`].filter(Boolean).join(" · "),
        info: { ...infoOf(m, e), action: { label: `Open at ${steps[0].number}. ${steps[0].label}`, href: `${urlOf(e.address)}#${nodeId.process(steps[0].id)}` } },
      },
    }];
  });
}

export function featureSpec(m: Model, f: Feature): FeatureSpec {
  const viewer = { platform: f.platform, service: f.service };
  const entry = f.entry;
  const left: Branch[] = [];

  // Entry: how the feature is started, whatever the protocol.
  const entrySrc = entry.source ? `architecture/${entry.source.file}:${entry.source.line}` : undefined;
  const entryBox: NodeData = entry.missing
    ? { variant: "missing", label: entry.label, sub: entry.missing.expectedFile, missing: true, info: missingInfo(entry.missing) }
    : {
        variant: entryVariant(entry), label: entry.label, sub: [entry.badge, ...entry.rows.filter(([k]) => k === "Auth" || k === "Streaming" || k === "Runs").map(([, v]) => v)].join(" · "),
        info: { variant: entryVariant(entry), tag: entry.badge, title: `Entry · ${entry.badge}`, source: entrySrc, rows: entry.inProcess ? entry.fn?.rows : entry.rows, action: entry.reference,
          table: entry.errors.length ? { title: "Errors", head: ["Code", "When"], rows: entry.errors } : undefined },
      };

  // What goes in and comes out hangs off the endpoint it belongs to. Only what the contract has is drawn:
  // a schedule has no request, a message no response, a call with no error codes no Errors box.
  const schema = (variant: "input" | "output", title: string, fields: Feature["input"], head: [string, string, string]): NodeData => ({
    variant, label: title, fields,
    info: { variant, title, source: entrySrc, description: entry.contractNote,
      table: { title: "Fields", head, rows: fields.map((x) => [x.name, x.type, x.rule ?? ""]) } },
  });
  const errorsBox = (): NodeData => ({
    variant: "errors", label: "Errors", fields: entry.errors.map(([code, when]) => ({ name: code, type: when })),
    info: { variant: "errors", title: "Errors", source: entrySrc, description: entry.contractNote, table: { title: "Errors", head: ["Code", "When"], rows: entry.errors } },
  });
  // One-way entries: how the trigger is answered, retried and dead-lettered, instead of a response.
  const outcomeBox = (rows: [string, string][]): NodeData => ({
    variant: "outcome", label: "Outcome", fields: rows.map(([name, type]) => ({ name, type })),
    info: { variant: "outcome", title: "Outcome", source: `${sourceOf(f)}`, rows,
      description: rows.length ? "How the trigger is answered, retried and dead-lettered. Rows come from the contract and the feature's outcome: block." : "Nothing declared yet. Add an outcome: block to the feature file: ack, retry, dead-letter, idempotency." },
  });
  // What the feature does to the world, worked out from its steps' calls.
  const emitsBox = (): NodeData => ({
    variant: "emits", label: "Side effects", fields: f.emits.map((e) => ({ name: e.label, type: e.detail })),
    info: { variant: "emits", title: "Side effects", description: "Worked out from the steps' calls. Write effect: on a call to correct a guess.",
      table: { title: "Effects", head: ["Effect", "Through", "Steps"], rows: f.emits.map((e) => [e.label, e.detail, [...new Set(e.calls.map((c) => f.steps.find((s) => s.id === c.step)?.number))].join(", ")]) } },
  });
  const contract = [
    f.input.length ? { id: nodeId.inputFields, data: schema("input", entry.inputTitle, f.input, ["Field", "Type", "Rule"]) } : null,
    entry.reply === "response" && f.output.length ? { id: nodeId.outputFields, data: schema("output", entry.outputTitle, f.output, ["Field", "Type", "Note"]) } : null,
    f.outcome && !entry.missing ? { id: nodeId.apiOutcome, data: outcomeBox(f.outcome) } : null,
    f.emits.length ? { id: nodeId.apiEmits, data: emitsBox() } : null,
    entry.errors.length ? { id: nodeId.apiErrors, data: errorsBox() } : null,
  ].filter((k) => k !== null);
  // endpoint → Entry → function → feature. The function sits next to the feature, and code that calls it goes
  // straight to it, past Entry. A feature with no endpoint has no Entry: its parameters hang off the function.
  const outside = !entry.inProcess;
  const entryBranch: Branch | null = outside ? { id: nodeId.api, data: branch("Entry", 1 + contract.length, true, "Entry"), kids: [{ id: nodeId.apiEndpoint, data: entryBox, kids: contract }] } : null;
  const callers: Kid[] = entry.fn ? callersOf(m, f) : [];
  // Next to an endpoint the function has no input of its own: it takes and returns what the entry says.
  const names = (list: Field[]) => (list.length ? `${list.map((x) => x.name).join(", ")} · from the contract` : "nothing");
  const takes: [string, string][] = [["Takes", names(entry.input)], ["Returns", names(entry.output)]];
  const fn: FeatureSpec["fn"] = entry.fn && {
    id: nodeId.apiFn,
    data: {
      variant: "function", label: outside ? `${entry.fn.name}()` : entry.label, sub: "entry function",
      info: { variant: "function", title: entry.fn.name, source: entrySrc ?? sourceOf(f), rows: [...(outside ? takes : []), ...entry.fn.rows],
        description: outside ? "Runs this feature. The endpoint calls it, and so can the features and functions of this service, without going over the network." : "Runs this feature, which has no endpoint: only features and functions of this service can start it.",
        table: !outside && entry.errors.length ? { title: "Errors", head: ["Code", "When"], rows: entry.errors } : undefined },
    },
    entry: entryBranch ?? undefined,
    kids: [...(outside ? [] : contract), ...callers],
  };
  if (entryBranch && !fn) left.push(entryBranch);

  // Dependencies: every distinct target, resolved or missing.
  const deps = new Map<string, Kid>();
  for (const st of f.steps) for (const c of st.calls) {
    if (c.group) continue; // a group of this process is drawn as its own box, not as a dependency
    const id = depId(m, c.to, c.ref);
    if (deps.has(id)) continue;
    const t = c.to ? m.entities[c.to] : null;
    deps.set(id, {
      id,
      lane: t?.kind === "function" ? reachOf(t) : undefined,
      data: t
        ? { variant: variantOf(t, viewer), label: t.name, sub: calledSub(m, t, viewer), essential: t.kind === "function" && (t as FunctionEntity).essential, reach: chipOf(t), draft: (t.kind === "feature" && t.status === "draft") || undefined, final: finalOf(t), info: { ...infoOf(m, t, viewer), action: { label: `Open ${t.name}`, href: urlOf(t.address) } } }
        : { variant: "missing", label: `Missing: ${c.ref}`, sub: c.missing?.expectedFile, missing: true, info: missingInfo(c.missing ?? { ref: c.ref, reason: "not found" }) },
    });
  }
  /** Calls to other services are one card per platform (or service, inside this one), in the place of the first. */
  const chainDeps = (targets: Target[], above: Map<string, string[]>) => {
    const out = new Map<string, Kid>();
    for (const [id, k] of deps) {
      const card = id.replace(/^dep:/, "uses:");
      const root = above.get(card)?.at(-1) ?? card;
      const chained = above.get(card)?.length || targets.some((t) => t.parent === card);
      const kid = (chained && chainKid(targets, root)) || k;
      if (!out.has(kid.id)) out.set(kid.id, kid);
    }
    return [...out.values()];
  };
  // Resources and services first, in the order steps call them; then the functions, boxed by level, narrowest first.
  const rank = (k: Kid) => (k.lane ? 1 + REACH_ORDER.indexOf(k.lane) : 0);
  const sorted = (list: Kid[]) => list.map((k, i) => ({ k, i })).sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i).map(({ k }) => k);

  // Process
  const aliases: Record<string, string> = {};
  const focus: Record<string, string[]> = {};
  // The contract side always lights down to the feature. The Entry branch and its endpoint light every
  // contract box; one contract box lights only its own path.
  const start = [nodeId.feature(lineKey(f)), ...(fn ? [fn.id] : [])];
  const entryPath = [...start, ...(outside ? [nodeId.api, nodeId.apiEndpoint] : [])];
  const contractIds = contract.map((k) => k.id);
  if (outside) focus[nodeId.api] = focus[nodeId.apiEndpoint] = [...entryPath, ...contractIds];
  for (const id of contractIds) focus[id] = [...entryPath, id];
  if (fn) focus[fn.id] = [...entryPath, ...contractIds, ...callers.map((k) => k.id)];
  for (const k of callers) focus[k.id] = [...start, k.id];
  const spine = [nodeId.feature(lineKey(f)), nodeId.group("process"), nodeId.group("deps")];
  // One card per dependency the steps use. Steps calling it draw one line each, labelled with the verb.
  const consumed = consumedBy(entry, m.entities);
  const verbOf = (st: Step, c: Call, t: Entity | null): string => {
    if (!t) return "call";
    return callVerb(c, st, t, consumed);
  };
  /** What a call gets back; for an async call, what it answers while nobody waits. */
  const gotBack = (c: Call) => (c.async && c.gets ? `not waited for: ${c.gets}` : c.gets ?? "");
  const keyOf = (c: Call) => nodeId.uses(c.to ?? `missing:${c.ref}`);
  const users = new Map<string, { st: Step; c: Call; t: Entity | null }[]>();
  for (const st of f.steps)
    for (const c of st.calls) {
      if (c.group) continue;
      const k = keyOf(c);
      users.set(k, [...(users.get(k) ?? []), { st, c, t: c.to ? m.entities[c.to] ?? null : null }]);
      aliases[nodeId.call(st.id, c.id)] = k;
    }
  const called = [...users].map(([id, list]) => {
    const { c, t } = list[0];
    const numbers = [...new Set(list.map((u) => u.st.number))];
    const usedBy = `${numbers.length === 1 ? "step" : "steps"} ${numbers.join(", ")}`;
    const own = t ? infoOf(m, t, viewer) : missingInfo(c.missing ?? { ref: c.ref, reason: "not found" });
    const target: Target = {
      id,
      lane: t?.kind === "function" ? reachOf(t) : undefined,
      tier: tierOf(t, f.service),
      data: {
        variant: t ? variantOf(t, viewer) : "missing",
        label: t?.name ?? `Missing: ${c.ref}`,
        sub: [t ? calledSub(m, t, viewer) : c.ref, usedBy].filter(Boolean).join(" · "),
        star: t?.kind === "function" && (t as FunctionEntity).essential,
        reach: t ? chipOf(t) : undefined,
        missing: !t,
        uses: true,
        info: {
          ...own,
          title: t?.name ?? `Missing: ${c.ref}`,
          description: `Used by ${usedBy}. ${own.description ?? ""}`.trim(),
          rows: [["Target", c.to ?? c.ref], ...((t && calledRows(m, t, viewer, numbers, list.map((u) => u.c))) ?? (own.rows ?? []).slice(0, 3))] as [string, string][],
          table: {
            title: "Calls", lead: true, head: ["Call", "Sends", "Receives"],
            // Steps making the very same call share one entry; "Used by" names them all.
            rows: [...new Map(list.map((u) => {
              const p = callParts(m, u.c);
              const row = [p.call || (u.t?.name ?? `Missing: ${u.c.ref}`), cell(p.sends), cell(gotBack(u.c))];
              return [row.join("\n"), row] as const;
            })).values()],
          },
          action: t ? { label: `Open ${t.name}`, href: urlOf(t.address) } : undefined,
        },
      } satisfies NodeData,
    };
    return { target, entity: t, steps: numbers };
  });
  const targets = chainCalls(m, viewer, called);
  const above = chainAbove(targets);
  const depKids = sorted(chainDeps(targets, above));
  left.push({ id: nodeId.group("deps"), data: branch("Dependencies", depKids.length, true, "Dependencies"), kids: depKids });
  const depOf = new Map([...users].map(([id, list]) => [id, depId(m, list[0].c.to, list[0].c.ref)]));
  for (const [id, list] of users) focus[id] = [...spine, id, depOf.get(id)!, ...new Set(list.map((u) => nodeId.process(u.st.id)))];

  // Side effects also lights the steps behind each row, and the cards they reach.
  focus[nodeId.apiEmits] = [...entryPath, ...spine, nodeId.apiEmits,
    ...f.emits.flatMap((e) => [...e.calls.flatMap((c) => [nodeId.process(c.step), aliases[nodeId.call(c.step, c.call)]]), depId(m, e.to, e.to)])];
  // The flow between steps and groups. A link names ids; a group is drawn as its box.
  const boxOf = (gid: string) => nodeId.group(`steps-${gid}`);
  const groupById = new Map(f.groups.map((g) => [g.id, g]));
  const stepById = new Map(f.steps.map((st) => [st.id, st]));
  const drawn = (id: string) => (groupById.has(id) ? boxOf(id) : nodeId.process(id));
  const nameOf = (id: string) => groupById.get(id)?.title ?? (stepById.has(id) ? numbered(stepById.get(id)!) : id);
  const known = (id: string) => groupById.has(id) || stepById.has(id);
  /** What a link carries when it does not say: the names its receiver gets from its sender. */
  const carried = (l: Link) => {
    const makers = new Set([l.from, ...(groupById.get(l.from)?.steps ?? [])]);
    const got = Object.entries(f.dataflow.needs[l.to] ?? {}).filter(([, srcs]) => srcs.some((s) => makers.has(s))).map(([n]) => n);
    return got.length ? got : undefined;
  };
  /** The implicit link a branch with no else takes when no condition holds: from the step, or from its group when it is the group's last. */
  const fallsThrough = (l: Link) =>
    !!l.implicit && f.steps.some((st) => st.fallthrough === l.to && (st.id === l.from || (st.group === l.from && groupById.get(l.from)?.steps.at(-1) === st.id)));
  const whenOf = (l: Link) => l.when ?? (l.otherwise ? "else" : undefined);
  const links: FlowLine[] = f.flow
    .filter((l) => known(l.from) && known(l.to))
    .map((l) => ({ from: drawn(l.from), to: drawn(l.to), when: whenOf(l), pass: l.pass ?? carried(l), ...(l.implicit ? { implicit: true } : {}), ...(fallsThrough(l) ? { fallthrough: true, stay: true } : {}), ...(l.otherwise && stepById.get(l.from)?.inOrder === l.to ? { stay: true } : {}) }));
  /** What a step or group publishes or writes: its own calls, and the groups it calls. */
  const emitsFor = (n: FlowNode) => emitsOf(groupById.has(n.id) ? f.steps.filter((st) => st.group === n.id) : f.steps.filter((st) => st.id === n.id), entry, m.entities, f.steps);
  const callTo = (st: Step, c: Call) => {
    const t = c.to ? m.entities[c.to] ?? null : null;
    return { verb: verbOf(st, c, t), name: t?.name ?? c.ref };
  };
  const ctx = { steps: f.steps, groups: f.groups, flow: f.flow, dataflow: f.dataflow, nameOf, callTo, hrefOf: (id: string) => `#${drawn(id)}` };
  const textOf = (n: FlowNode): FlowText => {
    const g = groupById.get(n.id);
    const t = g ? groupFlowText(ctx, g) : stepFlowText(ctx, n as Step);
    return { ...t, ladder: g ? groupLadder(ctx, g) : stepLadder(ctx, n as Step) };
  };
  /** The rows the ladder does not show. With a ladder, in and out are in it, and side effects in each step's calls. */
  const flowRows = (n: FlowNode, laid: boolean): [string, string][] => [
    ...(laid ? [] : [["Takes in", textOf(n).takesIn ?? said(n.in) ?? "—"], ["Hands on", textOf(n).handsOn ?? said(n.out) ?? "—"]] as [string, string][]),
    ...(!laid && emitsFor(n).length ? [["Side effects", emitsFor(n).map((e) => e.label).join(", ")] as [string, string]] : []),
    ...(n.next === "end" ? [["Next", "ends the process"] as [string, string]] : replies(n) ? [["Next", "ends the process: a reply ends the request"] as [string, string]] : []),
  ];
  /** A group's steps' links out of it: where the feature goes once the group is done. */
  const exitsOf = (g: Group) => f.steps.filter((st) => st.group === g.id && Array.isArray(st.next)).flatMap((st) => (st.next as Exclude<Step["next"], "end" | undefined>).filter((l) => !g.steps.includes(l.to)));
  const finalRows = (g: Group): [string, string][] => [
    ...(g.final ? [["Final", "yes: settled, not to be changed for a while"] as [string, string]] : []),
    ...(g.swap ? [["Function", g.swap.same ? `fn ${g.id}: same steps, in and out; it can replace this group` : `fn ${g.id} has the same id but ${g.swap.differs.join(", ")}`] as [string, string]] : []),
  ];
  const isCalled = (g: Group) => f.flow.some((l) => l.call !== undefined && l.to === g.id);
  const commandOf = (g: Group): Info["command"] =>
    g.swap?.same && isCalled(g)
      ? { label: "Replace with a call", text: swapCallSnippet(g.swap.fn), note: `In ${f.source.file.split("/").at(-1)}, put this in place of "- to: ${g.id}" in the step that calls the group, then remove the group, when you choose to switch.` }
      : g.swap?.same
      ? { label: "Replace with a call", text: swapSnippet(g, g.swap.fn, exitsOf(g)), note: `Put this step in the group's place in ${f.source.file.split("/").at(-1)} when you choose to switch.` }
      : g.final && !g.swap
        ? { label: "Export to a function", text: exportCommand(f.address, g.id), note: "Creates a function of this service with the group's id. The feature is not changed." }
        : undefined;
  /** Where a node goes next and where it is reached from, as the details box's links. */
  const linksOf = (id: string) => {
    const on = stepById.get(id)?.on;
    const out = f.flow.filter((l) => l.from === id && known(l.to)).map((l) => ({
      label: `${l.call !== undefined ? "Calls" : "Next"} → ${nameOf(l.to)}${l.when ? ` when ${on ? `${on} answers ` : ""}${l.when}` : l.otherwise ? " otherwise (else)" : ""}${l.pass?.length ? ` · passes ${l.pass.join(", ")}` : ""}${fallsThrough(l) ? " otherwise (no else: in order)" : l.implicit ? " (in order)" : ""}`,
      href: `#${drawn(l.to)}`,
    }));
    const inc = f.flow.filter((l) => l.to === id && known(l.from)).map((l) => ({
      label: `${l.call !== undefined ? "Called by" : "Comes from"} ← ${nameOf(l.from)}${l.when ? ` when ${l.when}` : l.otherwise ? " otherwise (else)" : ""}${fallsThrough(l) ? " otherwise (no else: in order)" : l.implicit ? " (in order)" : ""}`,
      href: `#${drawn(l.from)}`,
    }));
    return out.length || inc.length ? [...out, ...inc] : undefined;
  };
  /** Each end of a written link lights the other. */
  const linkedTo = (id: string) => [...links.filter((l) => !l.implicit).flatMap((l) => (l.from === id ? [l.to] : l.to === id ? [l.from] : [])), ...upstream(id)];
  /**
   * The written links back to the first column: what links here, what links to that, and so on. A step
   * is also reached through a link to its group. Lit with the node, so its path to the feature stays lit.
   */
  const boxOfStep = new Map(f.steps.filter((st) => st.group).map((st) => [nodeId.process(st.id), boxOf(st.group!)]));
  function upstream(id: string, seen = new Set<string>()): string[] {
    for (const to of [id, boxOfStep.get(id)])
      for (const l of links)
        if (to && !l.implicit && l.to === to && !seen.has(l.from)) {
          seen.add(l.from);
          upstream(l.from, seen);
        }
    return [...seen];
  }
  const groups = f.groups.map((g) => {
    const boxId = boxOf(g.id);
    const note = g.description ?? `${g.steps.length} step${g.steps.length === 1 ? "" : "s"}`;
    focus[boxId] = [boxId, ...linkedTo(boxId)];
    const { how, ladder } = textOf(g);
    const fnLink = g.swap ? [{ label: `Open fn ${g.id}`, href: urlOf(g.swap.fn) }] : [];
    return {
      id: g.id, boxId,
      data: {
        variant: "branch", label: g.title, sub: note, selectable: true, flow: inOut(g), emits: emitsFor(g).length || undefined, ends: g.next === "end" || g.steps.some((id) => replies(stepById.get(id)!) && g.steps.at(-1) === id) || undefined,
        final: g.final ? "final" : undefined, pattern: g.pattern && PATTERNS[g.pattern.use].name, parallel: g.parallel || undefined, async: f.steps.some((st) => st.calls.some((c) => c.group === g.id && c.async)) || undefined, swap: g.swap?.same ? m.entities[g.swap.fn]?.name : undefined,
        info: {
          variant: "branch", tag: "Group", title: g.title, description: note, how, ladder, source: `architecture/${f.source.file}:${g.line}`, ...codeInfo(m, f.address, g.code),
          rows: [["Group id", g.id], ...(ladder ? [] : [["Steps", g.steps.map((s) => nameOf(s)).join(", ")] as [string, string]]), ...flowRows(g, !!ladder), ...patternRows(g.pattern), ...finalRows(g)],
          links: ladder ? fnLink : [...(linksOf(g.id) ?? []), ...fnLink],
          command: commandOf(g),
        },
      } satisfies NodeData,
    };
  });
  const steps = f.steps.map((st) => {
    const sid = nodeId.process(st.id);
    aliases[`process_${st.position}_${st.id}`] = sid;
    aliases[`process_${st.position}_${st.id.replace(/-/g, "_")}`] = sid;
    // A step that uses one dependency twice draws one line, naming both verbs.
    const uses = new Map<string, string[]>();
    for (const c of st.calls) {
      if (c.group) continue;
      const k = keyOf(c);
      const verb = verbOf(st, c, c.to ? m.entities[c.to] ?? null : null);
      uses.set(k, [...new Set([...(uses.get(k) ?? []), verb])]);
    }
    focus[sid] = [...spine, sid, ...uses.keys(), ...[...uses.keys()].map((k) => depOf.get(k)!), ...linkedTo(sid)];
    const { how, ladder } = textOf(st);
    return {
      id: sid,
      group: st.group,
      data: {
        variant: st.kind,
        label: numbered(st),
        sub: st.calls.some((c) => c.async) && !said(st.out) ? `${said(st.in) ?? "…"} → nothing back` : inOut(st),
        async: st.calls.some((c) => c.async) || undefined,
        pattern: st.pattern && PATTERNS[st.pattern.use].name,
        emits: emitsFor(st).length || undefined,
        ends: st.next === "end" || replies(st) || undefined,
        info: {
          variant: st.kind, title: numbered(st), description: st.does, how, ladder, source: `${sourceOf(f)}`, ...codeInfo(m, f.address, st.code),
          rows: [["Step id", st.id], ...flowRows(st, !!ladder), ...patternRows(st.pattern)],
          rules: st.rules, map: st.map,
          table: st.calls.length ? { title: "Calls", lead: true, head: ["Call", "Sends", "Receives"], rows: st.calls.map((c) => {
            if (c.group) return [`Group: ${groupById.get(c.group)?.title ?? c.group}`, cell(c.sends), cell(c.gets)];
            // The URL, rpc, name() or statement heads the call; the dependency's name stands in when the step gives none.
            const p = callParts(m, c);
            const t = c.to ? m.entities[c.to] : undefined;
            return [t ? p.call || t.name : `Missing: ${c.ref}`, cell(p.sends), cell(gotBack(c))];
          }) } : undefined,
          links: ladder ? undefined : linksOf(st.id),
        },
      } satisfies NodeData,
      uses: [...uses].map(([target, verbs]) => ({ target, verb: verbs.join(" · ") })),
    };
  });
  // A card lights the steps using it and, so their path to the feature stays lit, the links up to them.
  for (const [id, list] of users) focus[id].push(...new Set(list.flatMap((u) => upstream(nodeId.process(u.st.id)))));
  // A dependency on the left lights its card on the right, and the steps using it.
  for (const d of deps.keys()) {
    const cards = [...depOf].filter(([, dep]) => dep === d).map(([id]) => id);
    focus[d] = [...spine, d, ...cards.flatMap((id) => focus[id])];
  }
  // What lights a card lights the cards in front of it; those light everything this page calls through them.
  for (const t of targets) if (!focus[t.id]) focus[t.id] = [...spine, t.id];
  for (const [id, up] of above) if (users.has(id)) for (const u of up) focus[u].push(...focus[id]);
  // The Dependencies list has the same cards, each lighting what its twin beside the steps does.
  const before: Record<string, string> = {};
  for (const t of targets) {
    if (!t.parent && !targets.some((k) => k.parent === t.id)) continue;
    focus[depOfCard(t.id)] = [...(focus[depOfCard(t.id)] ?? []), ...focus[t.id], depOfCard(t.id)];
    above.set(depOfCard(t.id), above.get(t.id)!.map(depOfCard));
    if (t.parent) Object.assign(before, { [t.id]: t.parent, [depOfCard(t.id)]: depOfCard(t.parent) });
  }
  for (const [k, ids] of Object.entries(focus)) focus[k] = [...new Set(ids.flatMap((id) => [id, ...(above.get(id) ?? [])]))];
  const folded = [...new Set(Object.values(before))];
  for (const io of ["input", "output"] as const)
    for (const fld of f[io]) aliases[`${io}:${fld.name}`] = io === "input" ? nodeId.inputFields : nodeId.outputFields;

  return {
    root: { id: nodeId.feature(lineKey(f)), data: { variant: "feature", label: lineName(f), sub: subOf(f), big: true, draft: f.status === "draft" || undefined, info: featureInfo(m, f) } },
    left, ...(fn ? { fn } : {}),
    process: { id: nodeId.group("process"), data: branch("Process", f.steps.length, false, "Process"), groups, steps, links, targets, folded, before },
    aliases,
    focus,
  };
}

/** A function's FINAL chip: settled, or settled but changed since. */
function finalOf(t: Entity): NodeData["final"] {
  const fin = t.kind === "function" ? (t as FunctionEntity).final : undefined;
  return fin ? (fin.changed ? "changed" : "final") : undefined;
}

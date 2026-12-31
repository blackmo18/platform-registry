import { libraryOf, platformOf, scopeOf, type Address } from "../../address";
import { KINDS } from "../../kinds";
import type { Client, FunctionEntity, Library, Model, Platform, Service } from "../../model/types";
import { box, edge, edgeSet } from "../build";
import { nodeId } from "../ids";
import { clientInfo, isServiceOnly, libraryInfo, serviceInfo, subOf } from "../info";
import type { Graph, GraphNode, Group } from "../types";
import { featuresCalled, relationOf, withCalls } from "./calls";
import { depId, dependencyNode, functionNode } from "./shared";
import { serviceUsed, usedServices } from "./used";

/** A lane replaced by one top-level box per kind of thing it holds. The layout orders the boxes to cross few lines. */
function byKind(lane: Group, nodes: ReadonlyMap<string, GraphNode>): Group[] {
  const kindOf = (id: string) => nodes.get(id)!.data.variant;
  const sections = [...new Set(lane.items.map(kindOf))].map((v) => ({
    id: nodeId.group(`data-${v}`),
    title: v === "missing" ? KINDS[v].label : `${KINDS[v].label}s`,
    note: "",
    items: lane.items.filter((id) => kindOf(id) === v),
  }));
  return sections;
}

/**
 * One platform in lanes: who comes in, its services by who may call them, the data it owns,
 * what other platforms provide (each a card that opens to its services and features), and the code (functions) it relies on.
 */
export function platformGraph(m: Model, p: Platform): Graph {
  const viewer = { platform: p.address };
  const lanes = {
    callers: { id: nodeId.group("callers"), title: "Clients and callers", note: "Who comes in", items: [] as string[] },
    client: { id: nodeId.group("client-facing"), title: "Client-facing services", note: "Client apps and other platforms may call them", items: [] as string[] },
    platforms: { id: nodeId.group("platform-facing"), title: "Platform-facing services", note: "Other platforms may call them", items: [] as string[] },
    internal: { id: nodeId.group("internal"), title: "Internal services", note: "Only this platform's services may call them", items: [] as string[] },
    data: { id: nodeId.group("data"), title: "Data and messaging", note: "Owned by this platform", items: [] as string[] },
    others: { id: nodeId.group("others"), title: "Provided by other platforms", note: "Who provides what", items: [] as string[] },
    libs: { id: nodeId.group("platform-libraries"), title: "Platform libraries", note: "Shared by this platform's services only", items: [] as string[] },
    code: { id: nodeId.group("code"), title: "Code", note: "Functions and libraries in use", items: [] as string[] },
  };
  const nodes = new Map<string, GraphNode>();
  const edges = edgeSet();
  const put = (lane: Group, n: GraphNode) => {
    if (nodes.has(n.id)) return n.id;
    nodes.set(n.id, n);
    lane.items.push(n.id);
    return n.id;
  };

  const services = p.services.map((a) => m.entities[a] as Service);
  for (const s of services)
    put(lanes[s.facing], box(nodeId.service(s.address), { variant: "service", label: s.name, sub: subOf(s), info: serviceInfo(m, s, viewer) }));

  // Who comes in: clients, and services of other platforms that use ours.
  for (const ca of m.clients) {
    const c = m.entities[ca] as Client;
    const mine = c.uses.filter((u) => u.to && platformOf(u.to) === p.address);
    if (!mine.length) continue;
    const id = put(lanes.callers, box(nodeId.client(c.id), { variant: "client", label: c.name, sub: subOf(c), info: clientInfo(m, c) }));
    for (const u of mine) edges.add(edge(id, nodeId.service(u.to!), { label: "calls", detail: u.how, quiet: true }));
  }
  for (const other of Object.values(m.entities).filter((e): e is Service => e.kind === "service" && e.platform !== p.address)) {
    for (const u of other.uses) {
      const target = u.to ? m.entities[u.to] : null;
      const into = target?.kind === "feature" ? target.service : target?.kind === "function" ? target.owner : u.to;
      if (!into || platformOf(into) !== p.address || m.entities[into]?.kind !== "service") continue;
      const id = put(lanes.callers, { ...dependencyNode(m, other.address, undefined, viewer, `${m.entities[other.platform]?.name} · calls in`), id: nodeId.service(other.address) });
      edges.add(edge(id, nodeId.service(into), { label: "calls", detail: u.how, quiet: true }));
    }
  }

  // The platform's own libraries: one box each, whatever their functions.
  const libBox = (l: Library) => put(lanes.libs, box(nodeId.library(l.address), { variant: "library", label: l.name, sub: subOf(l), reach: l.level, info: libraryInfo(l, m) }));
  for (const la of p.libraries) libBox(m.entities[la] as Library);

  // What our services use. Anything only one service may use stays on that service's page.
  const { used, chain, wayOf, platformCard } = usedServices(m, services, viewer);
  // Selecting a card lights which of our services use it, and selecting one of ours lights the cards it uses.
  const also: Record<string, string[]> = {};
  const lights = (from: string, to: string) => (also[from] ??= []).includes(to) || also[from].push(to);
  for (const r of p.resources) put(lanes.data, dependencyNode(m, r, undefined, viewer));
  for (const s of services) {
    for (const u of s.uses) {
      const target = u.to ? m.entities[u.to] : null;
      // A feature of another service counts as using that service.
      const to: Address | null = target?.kind === "feature" ? target.service : u.to;
      if (to === s.address) continue;
      const t = to ? m.entities[to] : null;
      if (t?.kind === "service" && t.platform !== p.address) {
        const id = nodeId.platform(t.platform);
        if (!nodes.has(id)) put(lanes.others, platformCard(t.platform));
        edges.add(edge(nodeId.service(s.address), id, { label: "calls", detail: u.how, quiet: true }));
        continue;
      }
      if (t && isServiceOnly(t)) continue;
      let id: string;
      const lib = t?.kind === "function" ? libraryOf(t.address) : null;
      if (lib && scopeOf(lib)?.level === "platform" && m.entities[lib]) {
        edges.add(edge(nodeId.service(s.address), libBox(m.entities[lib] as Library), { label: "uses", detail: `calls ${t!.name}`, quiet: true }));
        continue;
      }
      if (t?.kind === "service" && t.platform === p.address) id = nodeId.service(t.address);
      else if (t?.kind === "function") id = put(lanes.code, functionNode(m, t as FunctionEntity));
      else if (!t) id = put(lanes.data, dependencyNode(m, null, u.missing, viewer));
      else if (platformOf(t.address) === p.address) id = put(lanes.data, dependencyNode(m, t.address, undefined, viewer));
      else id = put(lanes.others, dependencyNode(m, t.address, undefined, viewer));
      edges.add(edge(nodeId.service(s.address), id ?? depId(m, to, u.ref), { label: relationOf(m, s, to), detail: u.how, quiet: true }));
    }
    for (const fa of s.functions) if (!isServiceOnly(m.entities[fa])) put(lanes.code, functionNode(m, m.entities[fa] as FunctionEntity));
  }

  for (const [a, { by }] of used) {
    if (!wayOf.has(a)) continue;
    for (const s of by) {
      const features = new Set([...featuresCalled(m, s, m.entities[a] as Service), ...s.uses.flatMap((u) => (u.to !== a && serviceUsed(m, u.to) === a ? u.to! : []))]);
      for (const id of new Set([...wayOf.get(a)!, ...[...features].flatMap((f) => wayOf.get(f)!)])) lights(nodeId.service(s.address), id);
      for (const id of [a, ...features].map((x) => wayOf.get(x)!.at(-1)!)) lights(id, nodeId.service(s.address));
    }
  }

  // A service that calls in says which of our endpoints it calls.
  for (const id of lanes.callers.items) {
    const other = Object.values(m.entities).find((e): e is Service => e.kind === "service" && nodeId.service(e.address) === id);
    const n = nodes.get(id)!;
    if (!other || !n.data.info) continue;
    n.data.info = withCalls(m, n.data.info, edges.list().filter((e) => e.source === id).flatMap((e) => services.filter((s) => nodeId.service(s.address) === e.target).map((to) => ({ from: other, to }))));
  }

  const groups = Object.values(lanes)
    .filter((g) => g.items.length)
    .flatMap((g) => (g.id === lanes.data.id ? byKind(g, nodes) : [g]));
  return { nodes: [...nodes.values()], edges: edges.list(), groups, ...(chain.length ? { chain, also } : {}), direction: "RIGHT" };
}

/** The essential functions this platform uses, for the "Key functions" strip. */
export function keyFunctions(m: Model, p: Platform): FunctionEntity[] {
  const used = new Set<Address>();
  for (const s of p.services.map((a) => m.entities[a] as Service)) {
    for (const u of s.uses) if (u.to && m.entities[u.to]?.kind === "function") used.add(u.to);
    s.functions.forEach((f) => used.add(f));
  }
  return [...used].map((a) => m.entities[a] as FunctionEntity).filter((f) => f.essential && !isServiceOnly(f));
}

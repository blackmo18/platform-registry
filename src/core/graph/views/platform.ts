import { platformOf, type Address } from "../../address";
import type { Client, FunctionEntity, Model, Platform, Service } from "../../model/types";
import { box, edge, edgeSet } from "../build";
import { nodeId } from "../ids";
import { clientInfo, serviceInfo, subOf } from "../info";
import type { Graph, GraphNode, Group } from "../types";
import { depId, dependencyNode, functionNode } from "./shared";

/**
 * One platform in lanes: who comes in, client-facing and internal services, the data it owns,
 * what other platforms provide, and the code (functions) it relies on.
 */
export function platformGraph(m: Model, p: Platform): Graph {
  const viewer = { platform: p.address };
  const lanes = {
    callers: { id: nodeId.group("callers"), title: "Clients and callers", note: "Who comes in", items: [] as string[] },
    facing: { id: nodeId.group("client-facing"), title: "Client-facing services", note: "Exposed to the outside", items: [] as string[] },
    internal: { id: nodeId.group("internal"), title: "Internal services", note: "Only called from inside", items: [] as string[] },
    data: { id: nodeId.group("data"), title: "Data and messaging", note: "Owned by this platform", items: [] as string[] },
    others: { id: nodeId.group("others"), title: "Provided by other platforms", note: "Who provides what", items: [] as string[] },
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
    put(s.facing === "client" ? lanes.facing : lanes.internal, box(nodeId.service(s.address), { variant: "service", label: s.name, sub: subOf(s), info: serviceInfo(m, s, viewer) }));

  // Who comes in: clients, and services of other platforms that use ours.
  for (const ca of m.clients) {
    const c = m.entities[ca] as Client;
    const mine = c.uses.filter((u) => u.to && platformOf(u.to) === p.address);
    if (!mine.length) continue;
    const id = put(lanes.callers, box(nodeId.client(c.id), { variant: "client", label: c.name, sub: subOf(c), info: clientInfo(m, c) }));
    for (const u of mine) edges.add(edge(id, nodeId.service(u.to!), { label: u.how ?? "uses", quiet: true }));
  }
  for (const other of Object.values(m.entities).filter((e): e is Service => e.kind === "service" && e.platform !== p.address)) {
    for (const u of other.uses) {
      const target = u.to ? m.entities[u.to] : null;
      const into = target?.kind === "feature" ? target.service : u.to;
      if (!into || platformOf(into) !== p.address || m.entities[into]?.kind !== "service") continue;
      const id = put(lanes.callers, dependencyNode(m, other.address, undefined, viewer, `${m.entities[other.platform]?.name} · calls in`));
      edges.add(edge(id, nodeId.service(into), { label: u.how ?? "uses", quiet: true }));
    }
  }

  // What our services use.
  for (const r of p.resources) put(lanes.data, dependencyNode(m, r, undefined, viewer));
  for (const s of services) {
    for (const u of s.uses) {
      const target = u.to ? m.entities[u.to] : null;
      // A feature of another service counts as using that service.
      const to: Address | null = target?.kind === "feature" ? target.service : u.to;
      if (to === s.address) continue;
      const t = to ? m.entities[to] : null;
      let id: string;
      if (t?.kind === "service" && t.platform === p.address) id = nodeId.service(t.address);
      else if (t?.kind === "function") id = put(lanes.code, functionNode(m, t as FunctionEntity));
      else if (!t) id = put(lanes.data, dependencyNode(m, null, u.missing, viewer));
      else if (platformOf(t.address) === p.address) id = put(lanes.data, dependencyNode(m, t.address, undefined, viewer));
      else id = put(lanes.others, dependencyNode(m, t.address, undefined, viewer, t.kind === "service" ? (t as Service).provides ?? subOf(t) : undefined));
      edges.add(edge(nodeId.service(s.address), id ?? depId(m, to, u.ref), { label: u.how ?? (t?.kind === "function" ? "calls" : "uses"), quiet: true }));
    }
    for (const fa of s.functions) put(lanes.code, functionNode(m, m.entities[fa] as FunctionEntity));
  }

  const groups = Object.values(lanes).filter((g) => g.items.length);
  return { nodes: [...nodes.values()], edges: edges.list(), groups, direction: "RIGHT" };
}

/** The essential functions this platform uses, for the "Key functions" strip. */
export function keyFunctions(m: Model, p: Platform): FunctionEntity[] {
  const used = new Set<Address>();
  for (const s of p.services.map((a) => m.entities[a] as Service)) {
    for (const u of s.uses) if (u.to && m.entities[u.to]?.kind === "function") used.add(u.to);
    s.functions.forEach((f) => used.add(f));
  }
  return [...used].map((a) => m.entities[a] as FunctionEntity).filter((f) => f.essential);
}

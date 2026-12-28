import { isDefaultLine, lineKey } from "../../versions";
import { platformOf, type Address } from "../../address";
import type { Client, Feature, Library, Model, Service } from "../../model/types";
import { box, edge, edgeSet, nodeSet } from "../build";
import { nodeId } from "../ids";
import { clientInfo, libraryInfo, reachOf, REACH_GROUP, REACH_ORDER, serviceInfo, subOf } from "../info";
import type { Graph, Group } from "../types";
import { relationOf, withCalls } from "./calls";
import { depId, dependencyNode, functionNode } from "./shared";
import { serviceUsed, usedServices } from "./used";

/** One service: who calls it on the left, everything it depends on to the right, its own functions too. */
export function serviceGraph(m: Model, s: Service): Graph {
  const viewer = { platform: s.platform, service: s.address };
  const nodes = nodeSet();
  const edges = edgeSet();
  const center = nodes.add(box(nodeId.service(s.address), { variant: "service", label: s.name, sub: subOf(s), big: true, info: serviceInfo(m, s, viewer) }));

  // Callers: clients and other services (directly, or through one of our features or functions).
  const callers: string[] = [];
  for (const ca of m.clients) {
    const c = m.entities[ca] as Client;
    for (const u of c.uses.filter((u) => u.to === s.address)) {
      const id = nodes.add(box(nodeId.client(c.id), { variant: "client", label: c.name, sub: subOf(c), info: clientInfo(m, c) }));
      edges.add(edge(id, center, { label: "calls", detail: u.how }));
      callers.push(id);
    }
  }
  for (const other of Object.values(m.entities).filter((e): e is Service => e.kind === "service" && e.address !== s.address)) {
    for (const u of other.uses) {
      const t = u.to ? m.entities[u.to] : null;
      const part = (t?.kind === "feature" && t.service === s.address) || (t?.kind === "function" && t.owner === s.address);
      if (u.to !== s.address && !part) continue;
      const id = nodes.add(box(nodeId.service(other.address), { variant: other.platform === s.platform ? "service" : "neighbour", label: other.name, sub: `${m.entities[other.platform]?.name} · calls in`, info: withCalls(m, serviceInfo(m, other, viewer), [{ from: other, to: s }]) }));
      edges.add(edge(id, center, { label: "calls", detail: u.how ?? (part ? t!.name : undefined) }));
      callers.push(id);
    }
  }

  // Dependencies, declared or used by features. Another service, or a feature of one, is a chain: platform → service →
  // feature, or service → feature inside this platform. Only the first card is on the page until it is opened.
  const { chain, wayOf, serviceCard, platformCard, howOf, howOfPlatform } = usedServices(m, [s], viewer);
  for (const u of s.uses) {
    const to = serviceUsed(m, u.to);
    if (to && to !== s.address) {
      if (wayOf.has(to)) continue;
      const p = platformOf(to)!;
      const inside = p === s.platform;
      edges.add(edge(center, nodes.add(inside ? serviceCard(to) : platformCard(p)), { label: "calls", detail: inside ? howOf(to) : howOfPlatform(p) }));
      continue;
    }
    const id = nodes.add(dependencyNode(m, u.to, u.missing, viewer));
    edges.add(edge(center, id, { label: relationOf(m, s, u.to), detail: u.how }));
  }
  for (const fa of s.functions) {
    const id = nodes.add(functionNode(m, m.entities[fa] as never));
    edges.add(edge(center, id, { label: "owns", quiet: true }));
  }
  // Resources and libraries declared inside this service: only its own features may use them.
  for (const ra of s.resources) {
    const id = nodes.add(dependencyNode(m, ra, undefined, viewer));
    edges.add(edge(center, id, { label: "owns", quiet: true }));
  }
  for (const la of s.libraries) {
    const l = m.entities[la] as Library;
    const id = nodes.add(box(nodeId.library(l.address), { variant: "library", label: l.name, sub: subOf(l), reach: l.level, info: libraryInfo(l, m) }));
    edges.add(edge(center, id, { label: "owns", quiet: true }));
    for (const fa of l.functions) if (nodes.has(nodeId.fn(fa))) edges.add(edge(id, nodeId.fn(fa), { label: "has", quiet: true }));
  }

  // Hovering a feature in the side list lights what that feature touches.
  const focus: Record<string, string[]> = {};
  for (const fa of s.features.filter(isDefaultLine)) {
    const f = m.entities[fa] as Feature;
    const deps = f.steps.flatMap((st) => st.calls.filter((c) => !c.group).map((c) => {
      // A call to another service lights the cards on the way to it, open or not.
      return (c.to && wayOf.get(c.to)) || [depId(m, c.to, c.ref)];
    }).flat());
    focus[nodeId.feature(lineKey(f))] = [center, ...callers, ...deps];
  }
  // Function cards boxed by the level that may use them; lines still end on the cards.
  const groups: Group[] = REACH_ORDER.map((reach) => ({
    id: nodeId.group(`fn-${reach}`), ...REACH_GROUP[reach], reach,
    items: nodes.list().filter((n) => n.id.startsWith("fn:") && reachOf(m.entities[n.id.slice(3)]) === reach).map((n) => n.id),
  })).filter((g) => g.items.length);
  return { nodes: nodes.list(), edges: edges.list(), focus, groups, ...(chain.length ? { chain } : {}), root: center, direction: "RIGHT" };
}

export type { Address };

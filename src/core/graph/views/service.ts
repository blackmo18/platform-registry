import { isDefaultLine, lineKey } from "../../versions";
import { platformOf, type Address } from "../../address";
import type { Client, Feature, Library, Model, Platform, Service } from "../../model/types";
import { box, edge, edgeSet, nodeSet } from "../build";
import { nodeId } from "../ids";
import { clientInfo, endpointOf, infoOf, libraryInfo, platformInfo, reachOf, REACH_GROUP, REACH_ORDER, serviceInfo, subOf } from "../info";
import type { Chained, Graph, Group } from "../types";
import { featuresCalled, relationOf, withCalls } from "./calls";
import { depId, dependencyNode, functionNode } from "./shared";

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
  const chain: Chained[] = [];
  const wayOf = new Map<Address, string[]>();
  const usedServices = new Map<Address, { features: Set<Address>; how: string[] }>();
  for (const u of s.uses) {
    const t = u.to ? m.entities[u.to] : undefined;
    const to = t?.kind === "service" ? t.address : t?.kind === "feature" ? t.service : null;
    if (!to || to === s.address) continue;
    const seen = usedServices.get(to) ?? { features: new Set(featuresCalled(m, s, m.entities[to] as Service)), how: [] };
    if (t!.kind === "feature") seen.features.add(t!.address);
    if (u.how) seen.how.push(u.how);
    usedServices.set(to, seen);
  }
  const addService = (a: Address, parent?: string) => {
    const t = m.entities[a] as Service;
    const { features, how } = usedServices.get(a)!;
    const pair = [{ from: s, to: t }];
    const names = [...features].map((f) => m.entities[f].name).join(", ");
    const node = box(nodeId.dep(a), { variant: "service", label: t.name, sub: names || subOf(t), info: withCalls(m, serviceInfo(m, t, viewer), pair) });
    const detail = [...new Set(how)].join(" · ") || undefined;
    if (parent) chain.push({ parent, node, edge: edge(parent, node.id, { detail }) });
    else edges.add(edge(center, nodes.add(node), { label: "calls", detail }));
    const way = [...(parent ? [parent] : []), node.id];
    wayOf.set(a, way);
    for (const fa of features) {
      const f = m.entities[fa] as Feature;
      const kid = box(nodeId.dep(fa), { variant: "feature", label: f.name, sub: f.entry.label, draft: f.status === "draft" || undefined, info: withCalls(m, infoOf(m, f, viewer), pair, fa) });
      chain.push({ parent: node.id, node: kid, edge: edge(node.id, kid.id, { detail: endpointOf(f.entry) }) });
      wayOf.set(fa, [...way, kid.id]);
    }
  };
  const addPlatform = (pa: Address) => {
    const p = m.entities[pa] as Platform;
    const mine = [...usedServices.keys()].filter((a) => platformOf(a) === pa);
    const id = nodes.add(box(nodeId.platform(pa), { variant: "platform", label: p.name, sub: mine.map((a) => m.entities[a].name).join(", "), info: withCalls(m, platformInfo(m, p), mine.map((a) => ({ from: s, to: m.entities[a] as Service }))) }));
    edges.add(edge(center, id, { label: "calls", detail: [...new Set(mine.flatMap((a) => usedServices.get(a)!.how))].join(" · ") || undefined }));
    for (const a of mine) addService(a, id);
  };
  for (const u of s.uses) {
    const t = u.to ? m.entities[u.to] : undefined;
    const service = t?.kind === "service" ? t.address : t?.kind === "feature" ? t.service : null;
    if (service && usedServices.has(service)) {
      if (wayOf.has(service)) continue;
      if (platformOf(service) === s.platform) addService(service);
      else addPlatform(platformOf(service)!);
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

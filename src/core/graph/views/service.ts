import type { Address } from "../../address";
import type { Client, Feature, Model, Service } from "../../model/types";
import { box, edge, edgeSet, nodeSet } from "../build";
import { nodeId } from "../ids";
import { clientInfo, serviceInfo, subOf } from "../info";
import type { Graph } from "../types";
import { depId, dependencyNode, functionNode } from "./shared";

/** One service: who calls it on the left, everything it depends on to the right, its own functions too. */
export function serviceGraph(m: Model, s: Service): Graph {
  const viewer = { platform: s.platform };
  const nodes = nodeSet();
  const edges = edgeSet();
  const center = nodes.add(box(nodeId.service(s.address), { variant: "service", label: s.name, sub: subOf(s), big: true, info: serviceInfo(m, s, viewer) }));

  // Callers: clients and other services (directly, or through one of our features).
  const callers: string[] = [];
  for (const ca of m.clients) {
    const c = m.entities[ca] as Client;
    for (const u of c.uses.filter((u) => u.to === s.address)) {
      const id = nodes.add(box(nodeId.client(c.id), { variant: "client", label: c.name, sub: subOf(c), info: clientInfo(m, c) }));
      edges.add(edge(id, center, { label: u.how ?? "uses" }));
      callers.push(id);
    }
  }
  for (const other of Object.values(m.entities).filter((e): e is Service => e.kind === "service" && e.address !== s.address)) {
    for (const u of other.uses) {
      const t = u.to ? m.entities[u.to] : null;
      if (u.to !== s.address && !(t?.kind === "feature" && t.service === s.address)) continue;
      const id = nodes.add(box(nodeId.service(other.address), { variant: other.platform === s.platform ? "service" : "external", label: other.name, sub: `${m.entities[other.platform]?.name} · calls in`, info: serviceInfo(m, other, viewer) }));
      edges.add(edge(id, center, { label: u.how ?? (t?.kind === "feature" ? t.name : "uses") }));
      callers.push(id);
    }
  }

  // Dependencies, declared or used by features.
  for (const u of s.uses) {
    const id = nodes.add(dependencyNode(m, u.to, u.missing, viewer));
    edges.add(edge(center, id, { label: u.how ?? "uses" }));
  }
  for (const fa of s.functions) {
    const id = nodes.add(functionNode(m, m.entities[fa] as never));
    edges.add(edge(center, id, { label: "owns", quiet: true }));
  }

  // Hovering a feature in the side list lights what that feature touches.
  const focus: Record<string, string[]> = {};
  for (const fa of s.features) {
    const f = m.entities[fa] as Feature;
    const deps = f.steps.flatMap((st) => st.calls.map((c) => depId(m, c.to, c.ref)));
    focus[nodeId.feature(f.id)] = [center, ...callers, ...deps];
  }
  return { nodes: nodes.list(), edges: edges.list(), focus, root: center, direction: "RIGHT" };
}

export type { Address };

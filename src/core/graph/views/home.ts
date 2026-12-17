import { platformOf, type Address } from "../../address";
import type { FunctionEntity, Library, Model, Platform, Service } from "../../model/types";
import { box, edge, edgeSet, nodeSet } from "../build";
import { nodeId } from "../ids";
import { clientInfo, libraryInfo, platformInfo, subOf } from "../info";
import type { Graph } from "../types";

/** All platforms, the client apps that use them, and the shared libraries they depend on. */
export function homeGraph(m: Model): Graph {
  const nodes = nodeSet();
  const edges = edgeSet();
  const platforms = m.platforms.map((a) => m.entities[a] as Platform);

  // Which platform uses which, and through what.
  const uses = new Map<Address, Set<string>>();
  const usedBy = new Map<Address, Set<string>>();
  const crossLinks: { from: Address; to: Address; label: string }[] = [];
  const libraryUse = new Map<string, Set<string>>(); // "platform>library" → function names
  for (const s of Object.values(m.entities).filter((e): e is Service => e.kind === "service")) {
    for (const u of s.uses) {
      if (!u.to) continue;
      const target = m.entities[u.to];
      if (target?.kind === "function" && (target as FunctionEntity).owner.startsWith("lib/")) {
        const key = `${s.platform}>${(target as FunctionEntity).owner}`;
        libraryUse.set(key, (libraryUse.get(key) ?? new Set()).add(target.name));
        continue;
      }
      const tp = platformOf(u.to);
      if (!tp || tp === s.platform) continue;
      const svcName = m.entities[target?.kind === "feature" ? target.service : u.to]?.name ?? u.to;
      const provides = target?.kind === "service" ? (target as Service).provides : undefined;
      crossLinks.push({ from: s.platform, to: tp, label: `${svcName}: ${provides ?? u.how ?? "uses"}` });
      uses.set(s.platform, (uses.get(s.platform) ?? new Set()).add(`${svcName} (${m.entities[tp]?.name ?? tp})`));
      usedBy.set(tp, (usedBy.get(tp) ?? new Set()).add(`${s.name} (${m.entities[s.platform]?.name})`));
    }
  }

  for (const p of platforms) {
    nodes.add(box(nodeId.platform(p.id), {
      variant: "platform", label: p.name, sub: subOf(p), big: true,
      info: platformInfo(m, p, [...(uses.get(p.address) ?? [])], [...(usedBy.get(p.address) ?? [])]),
    }));
  }
  for (const l of crossLinks) edges.add(edge(nodeId.platform(l.from), nodeId.platform(l.to), { label: l.label, quiet: true }));

  for (const ca of m.clients) {
    const c = m.entities[ca];
    if (c.kind !== "client") continue;
    const id = nodeId.client(c.id);
    nodes.add(box(id, { variant: "client", label: c.name, sub: subOf(c), info: clientInfo(m, c) }));
    for (const u of c.uses) {
      const p = u.to && platformOf(u.to);
      if (p) edges.add(edge(id, nodeId.platform(p), { label: u.how ?? "uses", quiet: true }));
    }
  }

  for (const [key, fns] of libraryUse) {
    const [p, lib] = key.split(">");
    const l = m.entities[lib] as Library | undefined;
    if (!l) continue;
    nodes.add(box(nodeId.library(lib), { variant: "library", label: l.name, sub: l.module, info: libraryInfo(l, m) }));
    edges.add(edge(nodeId.platform(p), nodeId.library(lib), { label: [...fns].join(", "), quiet: true }));
  }

  const count = (k: string) => Object.values(m.entities).filter((e) => e.kind === k).length;
  return {
    nodes: nodes.list(),
    edges: edges.list(),
    direction: "DOWN",
    overview: {
      variant: "platform", title: "All platforms",
      description: "Each box is a platform. Lines show which platform uses which, and what it provides. Client apps are the way in; libraries hold code every platform shares.",
      rows: [["Platforms", String(platforms.length)], ["Services", String(count("service"))], ["Features", String(count("feature"))], ["Functions", String(count("function"))], ["Client apps", String(m.clients.length)]],
    },
  };
}

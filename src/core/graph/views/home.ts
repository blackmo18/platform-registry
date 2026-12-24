import { platformOf } from "../../address";
import type { Library, Model, Platform } from "../../model/types";
import { box, edge, edgeSet, nodeSet } from "../build";
import { nodeId } from "../ids";
import { platformLinks } from "../platform-links";
import { clientInfo, libraryInfo, platformInfo, subOf } from "../info";
import type { Graph } from "../types";

/** All platforms, the client apps that use them, and the shared libraries they depend on. */
export function homeGraph(m: Model): Graph {
  const nodes = nodeSet();
  const edges = edgeSet();
  const platforms = m.platforms.map((a) => m.entities[a] as Platform);

  const { crossLinks, libraryUse } = platformLinks(m);

  for (const p of platforms) {
    nodes.add(box(nodeId.platform(p.id), {
      variant: "platform", label: p.name, sub: subOf(p), big: true,
      info: platformInfo(m, p),
    }));
  }
  for (const l of crossLinks) edges.add(edge(nodeId.platform(l.from), nodeId.platform(l.to), { label: l.service, detail: l.label, animated: true, arrow: true }));

  for (const ca of m.clients) {
    const c = m.entities[ca];
    if (c.kind !== "client") continue;
    const id = nodeId.client(c.id);
    nodes.add(box(id, { variant: "client", label: c.name, sub: subOf(c), info: clientInfo(m, c) }));
    for (const u of c.uses) {
      const p = u.to && platformOf(u.to);
      if (p) edges.add(edge(id, nodeId.platform(p), { label: m.entities[u.to!].name, detail: `${m.entities[u.to!].name}: ${u.how ?? "uses"}`, animated: true, arrow: true }));
    }
  }

  for (const [key, fns] of libraryUse) {
    const [p, lib] = key.split(">");
    const l = m.entities[lib] as Library | undefined;
    if (!l) continue;
    nodes.add(box(nodeId.library(lib), { variant: "library", label: l.name, sub: l.module, reach: l.level, info: libraryInfo(l, m) }));
    edges.add(edge(nodeId.platform(p), nodeId.library(lib), { label: "uses", detail: [...fns].join(", "), animated: true, arrow: true }));
  }

  const count = (k: string) => Object.values(m.entities).filter((e) => e.kind === k).length;
  return {
    nodes: nodes.list(),
    edges: edges.list(),
    direction: "DOWN",
    // Preferred landing page style (tiers, right-angle lines). Keep it: see AGENTS.md, "Landing page diagram".
    routed: true,
    overview: {
      variant: "platform", tag: "All platforms", title: "Landscape",
      description: "All platforms together. Each box is a platform, made of services. Lines show which platform uses which, and what it provides. Client apps are the way in; libraries hold code every platform shares.",
      rows: [["Platforms", String(platforms.length)], ["Services", String(count("service"))], ["Features", String(count("feature"))], ["Functions", String(count("function"))], ["Client apps", String(m.clients.length)]],
    },
  };
}

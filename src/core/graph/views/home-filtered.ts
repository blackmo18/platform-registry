import { libraryOf, platformOf, scopeOf, type Address } from "../../address";
import type { HomeFilter } from "../../home-filter";
import type { Client, Library, Model, Platform, Service } from "../../model/types";
import { box, edge, edgeSet } from "../build";
import { nodeId } from "../ids";
import { clientInfo, libraryInfo, platformInfo, serviceInfo, subOf } from "../info";
import type { Graph, GraphNode } from "../types";
import { relationOf, withCalls } from "./calls";
import { dependencyNode, nodeIdFor } from "./shared";

/**
 * The landing page with some platforms picked: each picked platform is a box holding its services, and lines go
 * from service to service. A platform they connect to is drawn faded, with only the services involved, or not at
 * all (`only`). A service belongs to the platform whose folder it is in. A queue or topic is drawn in the platform
 * that owns it when a service of another platform uses it, since that is how those services meet.
 */
export function filteredHomeGraph(m: Model, f: HomeFilter): Graph {
  const picked = new Set<Address>(f.platforms);
  const shown = (p: Address | null) => !!p && (picked.has(p) || !f.only);
  const inside = new Map<Address, GraphNode[]>(f.platforms.map((p) => [p, []]));
  const placed = new Set<string>();
  const edges = edgeSet();
  const libraries = new Map<Address, GraphNode>();

  /** Puts a service, or a resource another platform uses, in its platform's box. */
  const put = (a: Address): string => {
    const e = m.entities[a];
    const p = platformOf(a)!;
    const id = e.kind === "service" ? nodeId.service(a) : nodeIdFor(e);
    if (placed.has(id)) return id;
    placed.add(id);
    const node = e.kind === "service" ? box(id, { variant: "service", label: e.name, sub: subOf(e), info: serviceInfo(m, e) }) : dependencyNode(m, a, undefined, { platform: p });
    if (!inside.has(p)) inside.set(p, []);
    inside.get(p)!.push({ ...node, parentId: nodeId.platform(p), data: { ...node.data, faint: !picked.has(p) || undefined } });
    return id;
  };

  for (const p of f.platforms) for (const s of (m.entities[p] as Platform).services) put(s);

  const uses = Object.values(m.entities).filter((e): e is Service => e.kind === "service").flatMap((s) =>
    s.uses.flatMap((u) => {
      const t = u.to ? m.entities[u.to] : undefined;
      if (!t) return [];
      return [{ s, u, t: t.kind === "feature" ? m.entities[t.service] : t }];
    }));

  const pairs = new Map<Address, { from: Service; to: Service }[]>();
  const met = new Set<Address>();
  for (const { s, u, t } of uses) {
    const lib = libraryOf(t.address);
    if (lib) {
      // Only global libraries are drawn here, as on the whole landscape.
      if (!picked.has(s.platform) || scopeOf(lib)?.level !== "global" || m.entities[lib]?.kind !== "library") continue;
      const l = m.entities[lib] as Library;
      libraries.set(lib, box(nodeId.library(lib), { variant: "library", label: l.name, sub: l.module, reach: l.level, info: libraryInfo(l, m) }));
      edges.add(edge(nodeId.service(s.address), nodeId.library(lib), { label: "uses", detail: t.name, animated: true }));
      continue;
    }
    const tp = platformOf(t.address);
    if (!tp || t.address === s.address || (!picked.has(s.platform) && !picked.has(tp))) continue;
    if (tp === s.platform && t.kind !== "service") continue;
    if (!shown(s.platform) || !shown(tp)) continue;
    if (t.kind !== "service") met.add(t.address);
    else if (tp !== s.platform) for (const other of [s.address, t.address]) pairs.set(other, [...(pairs.get(other) ?? []), { from: s, to: t }]);
    edges.add(edge(put(s.address), put(t.address), { label: relationOf(m, s, t.address), detail: u.how, animated: true }));
  }
  // The other end of a shared queue or topic: the services of its own platform that use it.
  for (const { s, u, t } of uses)
    if (met.has(t.address) && platformOf(t.address) === s.platform) edges.add(edge(put(s.address), put(t.address), { label: relationOf(m, s, t.address), detail: u.how, animated: true }));

  const clients: GraphNode[] = [];
  for (const ca of m.clients) {
    const c = m.entities[ca] as Client;
    const mine = c.uses.filter((u) => u.to && picked.has(platformOf(u.to)!));
    if (!mine.length) continue;
    clients.push(box(nodeId.client(c.id), { variant: "client", label: c.name, sub: subOf(c), info: clientInfo(m, c) }));
    for (const u of mine) edges.add(edge(nodeId.client(c.id), put(u.to!), { label: "calls", detail: u.how, animated: true }));
  }

  const platforms = [...inside].flatMap(([a, kids]) => {
    const p = m.entities[a] as Platform;
    const faint = !picked.has(a) || undefined;
    const lane: GraphNode = {
      id: nodeId.platform(a), type: "lane", position: { x: 0, y: 0 },
      data: { variant: "platform", label: p.name, sub: faint ? `Connected · ${p.owner}` : subOf(p), nested: true, selectable: true, faint, info: platformInfo(m, p) },
    };
    // A service of a connected platform says which endpoints are called: its own, or ours by it.
    const said = kids.map((n) => {
      const s = [...pairs.keys()].find((x) => nodeId.service(x) === n.id);
      return faint && s ? { ...n, data: { ...n.data, info: withCalls(m, n.data.info, pairs.get(s)!) } } : n;
    });
    return [lane, ...said];
  });

  const names = (list: Address[]) => list.map((a) => m.entities[a].name).join(", ") || "—";
  const services = platforms.filter((n) => n.data.variant === "service" && !n.data.faint).length;
  return {
    nodes: [...clients, ...platforms, ...libraries.values()],
    edges: edges.list(),
    direction: "DOWN",
    routed: true,
    overview: {
      variant: "platform", tag: "Filtered", title: "Landscape",
      description: "The picked platforms, each with its services. Lines go from service to service. A faded platform is one they connect to, with only the services involved.",
      rows: [["Picked", names(f.platforms)], ["Connected", f.only ? "Hidden" : names([...inside.keys()].filter((a) => !picked.has(a)))], ["Services", String(services)]],
    },
  };
}

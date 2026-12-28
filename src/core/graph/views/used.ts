import { platformOf, type Address } from "../../address";
import type { Feature, Model, Platform, Service } from "../../model/types";
import { box, edge } from "../build";
import { nodeId } from "../ids";
import { endpointOf, infoOf, platformInfo, serviceInfo, subOf } from "../info";
import type { Chained, GraphNode } from "../types";
import { featuresCalled, withCalls, type Viewer } from "./calls";

/** The service a `uses` target stands for: itself, or the one its feature belongs to. */
export function serviceUsed(m: Model, to: Address | null | undefined): Address | null {
  const t = to ? m.entities[to] : undefined;
  return t?.kind === "service" ? t.address : t?.kind === "feature" ? t.service : null;
}

const listed = (texts: string[]) => [...new Set(texts)].join(" · ") || undefined;

/**
 * The other services that `users` (one service, or all of a platform's) list under `uses`, as cards: platform → service
 * → feature. A page puts the first card in its graph; what is behind it goes to `chain` and is drawn once it is opened.
 */
export function usedServices(m: Model, users: Service[], viewer: Viewer) {
  const used = new Map<Address, { features: Set<Address>; how: string[]; by: Service[] }>();
  for (const s of users) {
    for (const u of s.uses) {
      const to = serviceUsed(m, u.to);
      if (!to || to === s.address) continue;
      const hit = used.get(to) ?? { features: new Set<Address>(), how: [], by: [] };
      if (!hit.by.includes(s)) {
        hit.by.push(s);
        for (const f of featuresCalled(m, s, m.entities[to] as Service)) hit.features.add(f);
      }
      if (u.to !== to) hit.features.add(u.to!);
      if (u.how) hit.how.push(u.how);
      used.set(to, hit);
    }
  }
  const chain: Chained[] = [];
  /** The cards from the first one to a service or feature, itself included. */
  const wayOf = new Map<Address, string[]>();
  const pairs = (a: Address) => used.get(a)!.by.map((from) => ({ from, to: m.entities[a] as Service }));

  /** A service's card, with its features behind it. */
  const serviceCard = (a: Address, parent?: string): GraphNode => {
    const t = m.entities[a] as Service;
    const { features, how } = used.get(a)!;
    const names = [...features].map((f) => m.entities[f].name).join(", ");
    const node = box(nodeId.dep(a), { variant: "service", label: t.name, sub: names || subOf(t), info: withCalls(m, serviceInfo(m, t, viewer), pairs(a)) });
    if (parent) chain.push({ parent, node, edge: edge(parent, node.id, { detail: listed(how) }) });
    const way = [...(parent ? [parent] : []), node.id];
    wayOf.set(a, way);
    for (const fa of features) {
      const f = m.entities[fa] as Feature;
      const kid = box(nodeId.dep(fa), { variant: "feature", label: f.name, sub: f.entry.label, draft: f.status === "draft" || undefined, info: withCalls(m, infoOf(m, f, viewer), pairs(a), fa) });
      chain.push({ parent: node.id, node: kid, edge: edge(node.id, kid.id, { detail: endpointOf(f.entry) }) });
      wayOf.set(fa, [...way, kid.id]);
    }
    return node;
  };
  /** A platform's card, with its used services behind it. */
  const platformCard = (pa: Address): GraphNode => {
    const p = m.entities[pa] as Platform;
    const mine = [...used.keys()].filter((a) => platformOf(a) === pa);
    const node = box(nodeId.platform(pa), { variant: "platform", label: p.name, sub: mine.map((a) => m.entities[a].name).join(", "), info: withCalls(m, platformInfo(m, p), mine.flatMap(pairs)) });
    for (const a of mine) serviceCard(a, node.id);
    return node;
  };
  const howOf = (a: Address) => listed(used.get(a)!.how);
  const howOfPlatform = (pa: Address) => listed([...used].filter(([a]) => platformOf(a) === pa).flatMap(([, u]) => u.how));
  return { used, chain, wayOf, serviceCard, platformCard, howOf, howOfPlatform };
}

import { libraryOf, platformOf, scopeOf, type Address } from "../address";
import type { FunctionEntity, Model, Service } from "../model/types";

export interface PlatformLinks {
  /** Per platform: "Service (Platform)" it uses on other platforms. */
  uses: Map<Address, Set<string>>;
  /** Per platform: "Service (Platform)" on other platforms that use it. */
  usedBy: Map<Address, Set<string>>;
  /** One line per service `uses:` that crosses platforms. */
  crossLinks: { from: Address; to: Address; service: string; label: string }[];
  /** "platform>library" → names of the library's functions the platform uses. */
  libraryUse: Map<string, Set<string>>;
}

const cache = new WeakMap<Model, PlatformLinks>();

/** Which platform uses which, and through what: read from every service's `uses:`. Worked out once per model. */
export function platformLinks(m: Model): PlatformLinks {
  const hit = cache.get(m);
  if (hit) return hit;
  const links: PlatformLinks = { uses: new Map(), usedBy: new Map(), crossLinks: [], libraryUse: new Map() };
  const add = (map: Map<string, Set<string>>, key: string, value: string) => map.set(key, (map.get(key) ?? new Set()).add(value));
  for (const s of Object.values(m.entities).filter((e): e is Service => e.kind === "service")) {
    for (const u of s.uses) {
      if (!u.to) continue;
      const target = m.entities[u.to];
      // Only global libraries are drawn on the home page; platform and service ones stay on their own pages.
      if (target?.kind === "function" && libraryOf(target.address)) {
        if (scopeOf(target.address)?.level !== "global") continue;
        add(links.libraryUse, `${s.platform}>${(target as FunctionEntity).owner}`, target.name);
        continue;
      }
      const tp = platformOf(u.to);
      if (!tp || tp === s.platform) continue;
      const svcName = m.entities[target?.kind === "feature" ? target.service : target?.kind === "function" ? target.owner : u.to]?.name ?? u.to;
      const provides = target?.kind === "service" ? (target as Service).provides : undefined;
      links.crossLinks.push({ from: s.platform, to: tp, service: svcName, label: `${svcName}: ${provides ?? u.how ?? "uses"}` });
      add(links.uses, s.platform, `${svcName} (${m.entities[tp]?.name ?? tp})`);
      add(links.usedBy, tp, `${s.name} (${m.entities[s.platform]?.name})`);
    }
  }
  cache.set(m, links);
  return links;
}

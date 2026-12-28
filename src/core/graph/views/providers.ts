import { platformOf, type Address } from "../../address";
import type { Entity, Feature, FunctionEntity, Model, Service } from "../../model/types";
import { lineName } from "../../versions";
import { urlOf } from "../../urls";
import { nodeId } from "../ids";
import { endpointOf, infoOf, serviceInfo } from "../info";
import type { Info } from "../types";
import type { Target } from "./feature";

/**
 * Calls to other services, as a chain on a feature's page: step → platform → service → feature. A service of the
 * same platform starts the chain itself. Platforms and services fold; opened, they show everything the current
 * service calls there, and what this feature does not call is faded.
 */

/** A call target of this page, with what it stands for and the steps using it. */
export interface CallTarget {
  target: Target;
  entity: Entity | null;
  steps: string[];
}

const stepsText = (steps: string[]) => `${steps.length === 1 ? "step" : "steps"} ${steps.join(", ")}`;

/** Every service another one uses, the features it calls there, and who calls each. Archived lines are a record, so they are left out. */
function callsFrom(m: Model, from: Entity | undefined) {
  const found = new Map<Address, Map<Address, Set<string>>>();
  if (from?.kind !== "service") return found;
  const at = (s: Address) => found.get(s) ?? found.set(s, new Map()).get(s)!;
  for (const a of [...from.features, ...from.functions]) {
    const h = m.entities[a] as Feature | FunctionEntity;
    if (h.kind === "feature" && h.status === "archived") continue;
    for (const c of h.steps.flatMap((st) => st.calls)) {
      const t = c.to ? m.entities[c.to] : undefined;
      if (t?.kind === "service" && t.address !== from.address) at(t.address);
      if (t?.kind !== "feature" || t.service === from.address) continue;
      const by = at(t.service);
      by.set(t.address, (by.get(t.address) ?? new Set()).add(h.kind === "feature" ? lineName(h) : `${h.name}()`));
    }
  }
  for (const u of from.uses) {
    const t = u.to ? m.entities[u.to] : undefined;
    if (t?.kind === "service" && t.address !== from.address) at(t.address);
  }
  return found;
}

/** Puts the platform and service cards in front of the features and services the steps call. Other targets stay as they are. */
export function chainCalls(m: Model, page: { platform: Address | null; service: Address }, list: CallTarget[]): Target[] {
  const all = callsFrom(m, m.entities[page.service]);
  const here = m.entities[page.service]?.name ?? page.service;
  const serviceOfCall = ({ entity: e }: CallTarget) => (e?.kind === "service" ? e.address : e?.kind === "feature" && e.service !== page.service ? e.service : null);

  const called = new Map<Address, CallTarget[]>();
  for (const c of list) {
    const s = serviceOfCall(c);
    if (s) called.set(s, [...(called.get(s) ?? []), c]);
  }
  const stepsOf = (cs: CallTarget[]) => [...new Set(cs.flatMap((c) => c.steps))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  /** The calls of several targets in one table, each once. */
  const callsTable = (cs: CallTarget[]): Info["table"] => {
    const own = cs[0].target.data.info.table!;
    return { ...own, rows: [...new Map(cs.flatMap((c) => c.target.data.info.table?.rows ?? []).map((r) => [r.join("\n"), r])).values()] };
  };

  /** A service's card and, behind it, the features the current service calls: this page's first. */
  const service = (a: Address, parent?: string): Target[] => {
    const s = m.entities[a] as Service;
    const id = nodeId.uses(a);
    const cs = called.get(a) ?? [];
    const direct = cs.find((c) => c.entity?.kind === "service");
    const features = cs.filter((c) => c !== direct);
    const names = features.map((c) => c.target.data.label);
    const others = [...(all.get(a) ?? [])].filter(([f]) => !features.some((c) => c.entity!.address === f));
    const base = direct?.target.data.info ?? serviceInfo(m, s, { platform: page.platform ?? undefined });
    const endpoints = [...features.map((c) => endpointOf((c.entity as Feature).entry)), ...(direct?.target.data.info.rows ?? []).filter(([k]) => k === "Endpoint").map(([, v]) => v)];
    const card: Target = {
      id, tier: 3, parent,
      data: {
        variant: "service", label: s.name, uses: true, faint: !cs.length || undefined,
        sub: cs.length ? [...names, stepsText(stepsOf(cs))].join(" · ") : "Not called by this page",
        info: {
          ...base, variant: "service", title: s.name,
          description: `${cs.length ? `Used by ${stepsText(stepsOf(cs))}.` : `${here} uses it, but not from this page.`} ${s.description ?? ""}`.trim(),
          rows: [["Platform", m.entities[s.platform]?.name ?? s.platform], ["Service", s.name], ...(endpoints.length ? [[endpoints.length === 1 ? "Endpoint" : "Endpoints", endpoints.join(", ")] as [string, string]] : []),
            ...(others.length ? [[`Also called by ${here}`, others.map(([f]) => m.entities[f].name).join(", ")] as [string, string]] : [])],
          table: cs.length ? callsTable(cs) : undefined,
          action: { label: `Open ${s.name}`, href: urlOf(a) },
        },
      },
    };
    return [
      card,
      // The service and platform are the cards before it, so the feature's own line names its endpoint.
      ...features.map((c): Target => ({ ...c.target, parent: id, data: { ...c.target.data, sub: `${(c.entity as Feature).entry.label} · ${stepsText(c.steps)}` } })),
      ...others.map(([f, by]): Target => {
        const e = m.entities[f] as Feature;
        return {
          id: nodeId.uses(f), tier: 3, parent: id,
          data: {
            variant: "feature", label: e.name, sub: e.entry.label, uses: true, faint: true, draft: e.status === "draft" || undefined,
            info: {
              ...infoOf(m, e), description: `Not called by this page. ${e.summary ?? ""}`.trim(),
              rows: [["Platform", m.entities[e.platform]?.name ?? e.platform], ["Service", s.name], ["Endpoint", endpointOf(e.entry)], ["Called by", [...by].join(", ")]],
              action: { label: `Open ${e.name}`, href: urlOf(f) },
            },
          },
        };
      }),
    ];
  };

  const platform = (a: Address): Target[] => {
    const p = m.entities[a];
    const id = nodeId.uses(a);
    const mine = [...called.keys()].filter((s) => platformOf(s) === a);
    const others = [...all.keys()].filter((s) => platformOf(s) === a && !mine.includes(s));
    const cs = mine.flatMap((s) => called.get(s)!);
    const names = (l: Address[]) => l.map((s) => m.entities[s].name).join(", ");
    return [
      {
        id, tier: 3,
        data: {
          variant: "platform", label: p.name, sub: `${names(mine)} · ${stepsText(stepsOf(cs))}`, uses: true,
          info: {
            variant: "platform", title: p.name, source: infoOf(m, p).source,
            description: `Used by ${stepsText(stepsOf(cs))}. ${p.kind === "platform" ? p.description ?? "" : ""}`.trim(),
            rows: [["Services called", names(mine)], ...(others.length ? [[`Also used by ${here}`, names(others)] as [string, string]] : [])],
            table: callsTable(cs),
            action: { label: `Open ${p.name}`, href: urlOf(a) },
          },
        },
      },
      ...[...mine, ...others].flatMap((s) => service(s, id)),
    ];
  };

  // Each chain takes the place of the first call it holds.
  const done = new Set<string>();
  return list.flatMap((c) => {
    const s = serviceOfCall(c);
    if (!s) return [c.target];
    const p = platformOf(s)!;
    const root = p === page.platform ? s : p;
    if (done.has(root)) return [];
    done.add(root);
    return root === s ? service(s) : platform(p);
  });
}

/** The cards in front of each card, nearest first. */
export function chainAbove(targets: Target[]): Map<string, string[]> {
  const parent = new Map(targets.map((t) => [t.id, t.parent]));
  return new Map(targets.map((t) => {
    const up: string[] = [];
    for (let p = t.parent; p; p = parent.get(p)) up.push(p);
    return [t.id, up];
  }));
}

import { platformOf, type Address } from "../../address";
import type { Entity, Feature, Model, Service } from "../../model/types";
import { urlOf } from "../../urls";
import { nodeId } from "../ids";
import { endpointOf, infoOf, serviceInfo } from "../info";
import type { Info } from "../types";
import type { Kid, Target } from "./feature";

/**
 * Calls to other services, as a chain on a feature's page: step → platform → service → feature. A service of the
 * same platform starts the chain itself. Platforms and services fold. Only what this page calls is in the chain.
 */

/** A call target of this page, with what it stands for and the steps using it. */
export interface CallTarget {
  target: Target;
  entity: Entity | null;
  steps: string[];
}

const stepsText = (steps: string[]) => `${steps.length === 1 ? "step" : "steps"} ${steps.join(", ")}`;

/** Puts the platform and service cards in front of the features and services the steps call. Other targets stay as they are. */
export function chainCalls(m: Model, page: { platform: Address | null; service: Address }, list: CallTarget[]): Target[] {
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

  /** A service's card and, behind it, the features this page calls. */
  const service = (a: Address, parent?: string): Target[] => {
    const s = m.entities[a] as Service;
    const id = nodeId.uses(a);
    const cs = called.get(a)!;
    const direct = cs.find((c) => c.entity?.kind === "service");
    const features = cs.filter((c) => c !== direct);
    const names = features.map((c) => c.target.data.label);
    const base = direct?.target.data.info ?? serviceInfo(m, s, { platform: page.platform ?? undefined });
    const endpoints = [...features.map((c) => endpointOf((c.entity as Feature).entry)), ...(direct?.target.data.info.rows ?? []).filter(([k]) => k === "Endpoint").map(([, v]) => v)];
    const card: Target = {
      id, tier: 3, parent, brief: names.join(", ") || undefined,
      data: {
        variant: "service", label: s.name, uses: true,
        sub: [...names, stepsText(stepsOf(cs))].join(" · "),
        info: {
          ...base, variant: "service", title: s.name,
          description: `Used by ${stepsText(stepsOf(cs))}. ${s.description ?? ""}`.trim(),
          rows: [["Platform", m.entities[s.platform]?.name ?? s.platform], ["Service", s.name], ...(endpoints.length ? [[endpoints.length === 1 ? "Endpoint" : "Endpoints", endpoints.join(", ")] as [string, string]] : [])],
          table: callsTable(cs),
          action: { label: `Open ${s.name}`, href: urlOf(a) },
        },
      },
    };
    return [
      card,
      // The service and platform are the cards before it, so the feature's own line names its endpoint.
      ...features.map((c): Target => ({ ...c.target, parent: id, brief: (c.entity as Feature).entry.label, data: { ...c.target.data, sub: `${(c.entity as Feature).entry.label} · ${stepsText(c.steps)}` } })),
    ];
  };

  const platform = (a: Address): Target[] => {
    const p = m.entities[a];
    const id = nodeId.uses(a);
    const mine = [...called.keys()].filter((s) => platformOf(s) === a);
    const cs = mine.flatMap((s) => called.get(s)!);
    const names = mine.map((s) => m.entities[s].name).join(", ");
    return [
      {
        id, tier: 3, brief: names,
        data: {
          variant: "platform", label: p.name, sub: `${names} · ${stepsText(stepsOf(cs))}`, uses: true,
          info: {
            variant: "platform", title: p.name, source: infoOf(m, p).source,
            description: `Used by ${stepsText(stepsOf(cs))}. ${p.kind === "platform" ? p.description ?? "" : ""}`.trim(),
            rows: [["Services called", names]],
            table: callsTable(cs),
            action: { label: `Open ${p.name}`, href: urlOf(a) },
          },
        },
      },
      ...mine.flatMap((s) => service(s, id)),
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

/** The id a chain's card has in the Dependencies list. */
export const depOfCard = (id: string) => id.replace(/^uses:/, "dep:");

/** The same chain for the Dependencies list: a card and what is behind it, or null for a target that is in no chain. */
export function chainKid(targets: Target[], id: string): Kid | null {
  const t = targets.find((x) => x.id === id);
  if (!t) return null;
  const kids = targets.filter((x) => x.parent === id).map((x) => chainKid(targets, x.id)!);
  return { id: depOfCard(id), data: { ...t.data, uses: undefined, sub: t.brief }, ...(kids.length ? { kids, folds: true } : {}) };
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

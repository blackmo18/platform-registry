import { platformOf, serviceOf, type Address } from "../../address";
import type { Call, Entity, Feature, FunctionEntity, Model, Service } from "../../model/types";
import { lineName } from "../../versions";
import { callVerb, consumedBy } from "../../model/effects";
import { endpointOf, subOf } from "../info";
import type { Info } from "../types";

/**
 * What the details box and the boxes say about a call from one service to another: which platform, which service,
 * which endpoint. The endpoint is known only when the call names the feature behind it; a call that names just the
 * service says so, instead of passing off its `sends:` text as the endpoint.
 */

/** Whose view it is: names on other platforms, and in other services, are spelled out. */
export interface Viewer {
  platform?: string;
  service?: Address;
}

const nameOf = (m: Model, a: Address | null | undefined) => (a && m.entities[a]?.name) || a || "?";
/** The service a service or feature belongs to, when that is not the viewer's own. */
const otherService = (e: Entity, viewer: Viewer): Address | null => {
  const s = e.kind === "service" ? e.address : e.kind === "feature" ? e.service : null;
  return s && s !== viewer.service ? s : null;
};

/** "Post ledger entry · Ledger Service · Fees Platform": a called thing with where it is. Anything else keeps its name. */
export function calledName(m: Model, e: Entity, viewer: Viewer): string {
  const s = otherService(e, viewer);
  if (!s) return e.name;
  return [e.name, e.kind === "feature" && nameOf(m, s), nameOf(m, platformOf(s))].filter(Boolean).join(" · ");
}

/** The second line of a box: its platform and service come first when they are not the viewer's own. */
export function calledSub(m: Model, e: Entity, viewer: Viewer): string | undefined {
  const s = otherService(e, viewer);
  if (!s) return subOf(e);
  // Short on the box: the endpoint and the rest are in the details box.
  const platform = platformOf(s) !== viewer.platform && nameOf(m, platformOf(s));
  return e.kind === "feature" ? [nameOf(m, s), platform].filter(Boolean).join(" · ") : platform || subOf(e);
}

/** Rows for a called service or feature on a feature's page; null when it is not another service's. */
export function calledRows(m: Model, e: Entity, viewer: Viewer, steps: string[]): [string, string][] | null {
  const s = otherService(e, viewer);
  if (!s) return null;
  const at = `step${steps.length === 1 ? "" : "s"} ${steps.join(", ")}`;
  return [
    ["Platform", nameOf(m, platformOf(s))],
    ["Service", nameOf(m, s)],
    ["Endpoint", e.kind === "feature" ? endpointOf(e.entry) : `Not named: ${at} call${steps.length === 1 ? "s" : ""} the service, not one of its features`],
  ];
}

/** Every call the features and functions of `from` make to an endpoint of `to`. Archived lines are a record, so they are left out. */
function callsBetween(m: Model, from: Service, to: Service) {
  const holders = [...from.features, ...from.functions].map((a) => m.entities[a] as Feature | FunctionEntity);
  return holders.flatMap((h) =>
    h.kind === "feature" && h.status === "archived" ? [] : h.steps.flatMap((st) =>
      st.calls.flatMap((c: Call) => {
        const t = c.to ? m.entities[c.to] : undefined;
        if (!t || (t.kind !== "service" && t.kind !== "feature") || (t.kind === "service" ? t.address : serviceOf(t.address)) !== to.address) return [];
        return [{ by: `${h.kind === "feature" ? lineName(h) : `${h.name}()`}, step ${st.number}`, endpoint: t.kind === "feature" ? endpointOf(t.entry) : null, sends: c.sends ?? "" }];
      })));
}

/**
 * Adds to a service's details which of its endpoints are called, by which features. `pairs` are the services calling
 * and called: one pair on a service page; on a platform page, each of its services that has the dependency.
 */
export function withCalls(m: Model, info: Info, pairs: { from: Service; to: Service }[]): Info {
  const several = (key: "from" | "to") => new Set(pairs.map((p) => p[key].address)).size > 1;
  const calls = pairs.flatMap((p) => callsBetween(m, p.from, p.to).map((c) => ({ ...c, ...p })));
  const named = [...new Set(calls.flatMap((c) => c.endpoint ?? []))];
  const unnamed = calls.filter((c) => !c.endpoint).length;
  const said = [...named, ...(unnamed ? [`${named.length ? "and " : ""}${unnamed} call${unnamed === 1 ? "" : "s"} to the service, endpoint not named`] : [])].join(", ");
  const rows = info.rows ?? [];
  return {
    ...info,
    rows: [...rows.slice(0, 1), ["Endpoints called", said || "None: no step calls it yet"], ...rows.slice(1)],
    table: calls.length ? {
      title: "Endpoint calls", head: ["Called by", "Endpoint", "Sends"],
      rows: calls.map((c) => [several("from") ? `${c.from.name}: ${c.by}` : c.by, `${several("to") ? `${c.to.name}: ` : ""}${c.endpoint ?? "not named"}`, c.sends]),
    } : undefined,
  };
}

const WORD = { create: "writes", update: "writes", delete: "writes", publish: "publishes", read: "reads", receive: "consumes", call: "calls", runs: "calls" } as const;

/** The word on a line from a service to what it depends on, from what its steps do there. The author's `how:` is the detail. */
export function relationOf(m: Model, s: Service, to: Address | null): string {
  const t = to ? m.entities[to] : undefined;
  if (!t || t.kind === "function" || t.kind === "library") return "uses";
  if (t.kind !== "resource" && t.kind !== "event") return "calls";
  if (t.kind === "resource" && t.type === "external") return "calls";
  const words = new Set<string>();
  for (const a of [...s.features, ...s.functions]) {
    const h = m.entities[a] as Feature | FunctionEntity;
    if (h.kind === "feature" && h.status === "archived") continue;
    const consumed = h.kind === "feature" ? consumedBy(h.entry, m.entities) : new Set<Address>();
    if (consumed.has(t.address)) words.add("consumes");
    for (const st of h.steps) for (const c of st.calls) if (c.to === t.address) words.add(WORD[callVerb(c, st, t, consumed)]);
  }
  return ["consumes", "publishes", "reads", "writes", "calls"].filter((w) => words.has(w)).join(" · ") || "uses";
}

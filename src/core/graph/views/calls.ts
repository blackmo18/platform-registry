import { platformOf, serviceOf, type Address } from "../../address";
import type { Call, Entity, Feature, FunctionEntity, Model, Service } from "../../model/types";
import { lineName } from "../../versions";
import { callVerb, consumedBy } from "../../model/effects";
import { endpointOf, subOf } from "../info";
import type { Info } from "../types";

/**
 * What the details box and the boxes say about a call from one service to another: which platform, which service,
 * which endpoint. The endpoint comes from the contract when the call names the feature behind it. A call that names
 * just the service has only what its `sends:` says, and is marked so, because nothing checks that text.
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

/** The second line of a box: its platform and service come first when they are not the viewer's own. */
export function calledSub(m: Model, e: Entity, viewer: Viewer): string | undefined {
  const s = otherService(e, viewer);
  if (!s) return subOf(e);
  // Short on the box: the endpoint and the rest are in the details box.
  const platform = platformOf(s) !== viewer.platform && nameOf(m, platformOf(s));
  return e.kind === "feature" ? [nameOf(m, s), platform].filter(Boolean).join(" · ") : platform || subOf(e);
}

const HTTP = /^((?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/\S*)(?:\s+(?:·\s*)?(.*))?$/;
const NAMED = /^([^{]\S*(?:\s+[^\s{]\S*)*)\s+(\{.*\})$/;

/**
 * A call split into what is called and what is sent to it. What is called: the function, as `name()`; the endpoint of a
 * named feature, from its contract; otherwise the start of `sends:` (a URL, an rpc, a statement, a message's name).
 * `sends` is the payload alone, empty when the call has none of its own.
 */
export function callParts(m: Model, c: Call): { call: string; sends: string } {
  const t = c.to ? m.entities[c.to] : undefined;
  const text = c.sends ?? "";
  if (t?.kind === "function") return { call: `${t.name}()`, sends: text };
  // Run inside the service: never its URL, which this call does not use.
  if (t?.kind === "feature" && c.inProcess) return { call: t.entry.fn ? `${t.entry.fn.name}()` : "function not named", sends: text };
  const split = HTTP.exec(text) ?? NAMED.exec(text);
  const own = t?.kind === "feature" ? t.entry.label : undefined;
  if (split) return { call: own ?? split[1], sends: split[2] ?? "" };
  if (own) return { call: own, sends: text };
  // A statement or command has spaces and no payload apart from itself; a lone word or a {…} is the payload.
  const command = /\s/.test(text) && !text.startsWith("{") && t?.kind !== "service";
  return command ? { call: text, sends: "" } : { call: "", sends: text };
}

/** An empty cell of a call table. */
export const cell = (s: string | undefined) => s || "—";

const UNCHECKED = "as written in the step, not checked";

/** Rows for a called service or feature on a feature's page; null when it is not another service's. */
export function calledRows(m: Model, e: Entity, viewer: Viewer, steps: string[], calls: Call[]): [string, string][] | null {
  const s = otherService(e, viewer);
  if (!s) return null;
  const written = [...new Set(calls.map((c) => callParts(m, c).call).filter(Boolean))].join(", ");
  const at = `step${steps.length === 1 ? "" : "s"} ${steps.join(", ")}`;
  return [
    ["Platform", nameOf(m, platformOf(s))],
    ["Service", nameOf(m, s)],
    ["Endpoint", e.kind === "feature" ? endpointOf(e.entry) : written ? `${written} (${UNCHECKED})` : `Not named: ${at} call${steps.length === 1 ? "s" : ""} the service, not one of its features`],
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
        return [{ by: h.kind === "feature" ? lineName(h) : `${h.name}()`, feature: t.kind === "feature" ? t.address : null, endpoint: t.kind === "feature" ? endpointOf(t.entry) : null, ...callParts(m, c) }];
      })));
}

/**
 * Adds to a service's details which of its endpoints are called, by which features. `pairs` are the services calling
 * and called: one pair on a service page; on a platform page, each of its services that has the dependency.
 * `feature` keeps the calls to that one.
 */
export function withCalls(m: Model, info: Info, pairs: { from: Service; to: Service }[], feature?: Address): Info {
  const several = (key: "from" | "to") => new Set(pairs.map((p) => p[key].address)).size > 1;
  const calls = pairs.flatMap((p) => callsBetween(m, p.from, p.to).filter((c) => !feature || c.feature === feature).map((c) => ({ ...c, ...p })));
  const named = [...new Set(calls.flatMap((c) => c.endpoint ?? []))];
  const written = [...new Set(calls.flatMap((c) => (!c.endpoint && c.call ? c.call : [])))];
  const unnamed = calls.filter((c) => !c.endpoint && !c.call).length;
  const said = [...named, ...(written.length ? [`${written.join(", ")} (${UNCHECKED})`] : []), ...(unnamed ? [`${named.length + written.length ? "and " : ""}${unnamed} call${unnamed === 1 ? "" : "s"} to the service, endpoint not named`] : [])].join(", ");
  const rows = info.rows ?? [];
  return {
    ...info,
    rows: [...rows.slice(0, 1), ["Endpoints called", said || "None: no step calls it yet"], ...rows.slice(1)],
    table: calls.length ? {
      title: "Endpoint calls", head: ["Caller", "Endpoint"],
      // One row per caller and endpoint, however many steps make the call.
      rows: [...new Map(calls.map((c) => {
        const row = [several("from") ? `${c.from.name}: ${c.by}` : c.by, `${several("to") ? `${c.to.name}: ` : ""}${c.call || "not named"}`];
        return [row.join("\n"), row] as const;
      })).values()],
    } : undefined,
  };
}

/** The features of another service that `from` calls, in the order its features and functions do. */
export const featuresCalled = (m: Model, from: Service, to: Service): Address[] => [...new Set(callsBetween(m, from, to).flatMap((c) => c.feature ?? []))];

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

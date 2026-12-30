import type { Address } from "./address";
import { isDefaultLine, versionText } from "./versions";
import { entryLine, FACING_LABEL } from "./graph/info";
import type { Client, Facing, Feature, Model, Platform, Resource, Service } from "./model/types";

/**
 * The registry above one feature: who talks to whom, short enough to read before designing or changing
 * something. Built from the linked model only. Addresses are given everywhere, so the next command can use them.
 */
export interface Landscape {
  scope: Address | null;
  platforms: { address: Address; name: string; owner: string; description: string; services: { address: Address; name: string; facing: Facing; description: string; features: number; drafts: number }[] }[];
  clients: { address: Address; name: string; uses: string[] }[];
  /** What crosses a platform border. */
  links: { from: Address; to: Address; how?: string }[];
}
export interface ServiceView {
  address: Address;
  name: string;
  description: string;
  facing: Facing;
  owner: string;
  runtime: string;
  style?: string;
  repo?: string;
  features: { address: Address; name: string; entry: string; version: string; summary: string; calls: string[] }[];
  resources: string[];
  functions: Address[];
  uses: { to: string; how?: string }[];
  calledBy: string[];
  /** Channels it sends or receives, and who is on the other side. */
  events: { address: Address; channel: string; from: string[]; to: string[] }[];
}

const service = (m: Model, a: Address | null) => {
  const e = a ? m.entities[a] : undefined;
  return e?.kind === "service" ? e.address : e?.kind === "feature" || e?.kind === "event" ? e.service : null;
};
const all = <K extends string>(m: Model, kind: K) => Object.values(m.entities).filter((e) => e.kind === kind).sort((a, b) => (a.address < b.address ? -1 : 1));
const served = (m: Model, s: Service) => s.features.filter(isDefaultLine).map((a) => m.entities[a] as Feature);

/** Every platform and service, the clients, and each dependency from one platform to another. */
export function landscape(m: Model): Landscape {
  const links: Landscape["links"] = [];
  for (const s of all(m, "service") as Service[])
    for (const u of s.uses) {
      const e = u.to ? m.entities[u.to] : undefined;
      const to = service(m, u.to) ?? (e?.kind === "resource" ? e.address : null);
      if (to && to.split("/")[0] !== s.platform && !links.some((l) => l.from === s.address && l.to === to && l.how === u.how)) links.push({ from: s.address, to, how: u.how });
    }
  return {
    scope: null,
    platforms: (m.platforms.map((a) => m.entities[a]) as Platform[]).map((p) => ({
      address: p.address, name: p.name, owner: p.owner, description: p.description,
      services: p.services.map((a) => m.entities[a] as Service).map((s) => ({ address: s.address, name: s.name, facing: s.facing, description: s.description, features: served(m, s).length, drafts: served(m, s).filter((f) => f.status === "draft").length })),
    })),
    clients: (m.clients.map((a) => m.entities[a]) as Client[]).map((c) => ({ address: c.address, name: c.name, uses: c.uses.map((u) => `${u.to ?? `${u.ref} (missing)`}${u.how ? ` (${u.how})` : ""}`) })),
    links,
  };
}

export function serviceView(m: Model, address: Address): ServiceView {
  const s = m.entities[address];
  if (s?.kind !== "service") throw new Error(`${address} is not a service.`);
  const steps = (Object.values(m.entities).filter((e) => e.kind === "feature" && e.status !== "archived") as Feature[]).flatMap((f) => f.steps.flatMap((st) => st.calls.map((c) => ({ f, st, c }))));
  const at = (x: { f: Feature; st: { id: string } }) => `${x.f.address}#${x.st.id}`;
  const calledBy = [
    ...(all(m, "client") as Client[]).filter((c) => c.uses.some((u) => service(m, u.to) === address)).map((c) => `${c.address} (client app)`),
    ...steps.filter((x) => x.f.service !== address && m.entities[x.c.to ?? ""]?.kind !== "event" && service(m, x.c.to) === address).map((x) => `${at(x)} -> ${x.c.to}`),
    // Declared in service.yaml with no step that says where: still a caller.
    ...(all(m, "service") as Service[]).filter((o) => o.address !== address && o.uses.some((u) => u.origin === "declared" && m.entities[u.to ?? ""]?.kind !== "event" && service(m, u.to) === address) && !steps.some((x) => x.f.service === o.address && service(m, x.c.to) === address)).map((o) => `${o.address} (declared, no step names it)`),
  ];
  const events = new Map<Address, { from: Set<string>; to: Set<string> }>();
  const note = (ev: Address, side: "from" | "to", who: string) => {
    if (!events.has(ev)) events.set(ev, { from: new Set(), to: new Set() });
    events.get(ev)![side].add(who);
  };
  for (const f of new Set(steps.map((x) => x.f)))
    for (const e of f.emits.filter((e) => e.effect === "publish")) {
      // A message on a topic or queue is the event that travels on it.
      const t = m.entities[e.to];
      const evs = t?.kind === "event" ? [t.address] : t?.kind === "resource" ? (t as Resource).events : [];
      for (const ev of evs) for (const c of e.calls) note(ev, "from", `${f.address}#${c.step}`);
    }
  for (const f of all(m, "feature") as Feature[]) if (f.entry.event && f.status !== "archived") note(f.entry.event, "to", f.address);
  const mine = [...events].filter(([ev, x]) => service(m, ev) === address || [...x.from, ...x.to].some((w) => w.startsWith(`${address}/`)));
  return {
    address, name: s.name, description: s.description, facing: s.facing, owner: s.owner, runtime: s.runtime, style: s.style, repo: s.repo,
    features: served(m, s).map((f) => ({
      address: f.address, name: f.name, entry: entryLine(f.entry), version: f.status === "draft" ? `${f.version} · DRAFT` : versionText(f), summary: f.summary,
      calls: [...new Set(f.steps.flatMap((st) => st.calls.filter((c) => !c.group).map((c) => c.to ?? `${c.ref} (missing)`)))],
    })),
    resources: [...s.resources, ...(m.entities[s.platform] as Platform).resources.filter((r) => s.uses.some((u) => u.to === r))].map((a) => `${a} (${(m.entities[a] as Resource).type}${(m.entities[a] as Resource).detail ? `, ${(m.entities[a] as Resource).detail}` : ""})`),
    functions: s.functions,
    uses: s.uses.map((u) => ({ to: u.to ?? `${u.ref} (missing)`, how: u.how })),
    calledBy,
    events: mine.map(([ev, x]) => ({ address: ev, channel: (m.entities[ev] as { channel?: string }).channel ?? "", from: [...x.from], to: [...x.to] })).sort((a, b) => (a.address < b.address ? -1 : 1)),
  };
}

const list = (title: string, items: string[]) => (items.length ? [`**${title}**`, ...items.map((x) => `- ${x}`), ""] : []);

export function landscapeMarkdown(l: Landscape): string {
  return [
    "# Landscape", "",
    ...l.platforms.flatMap((p) => [
      `## ${p.name} \`${p.address}\` · ${p.owner}`, p.description, "",
      ...p.services.map((s) => `- \`${s.address}\` ${s.name} (${FACING_LABEL[s.facing].toLowerCase()}, ${s.features} feature${s.features === 1 ? "" : "s"}${s.drafts ? `, ${s.drafts} draft` : ""}): ${s.description}`), "",
    ]),
    "## Clients", "", ...(l.clients.length ? l.clients.map((c) => `- \`${c.address}\` ${c.name} -> ${c.uses.join(", ")}`) : ["_none_"]), "",
    "## From platform to platform", "", ...(l.links.length ? l.links.map((x) => `- \`${x.from}\` -> \`${x.to}\`${x.how ? `: ${x.how}` : ""}`) : ["_none_"]), "",
    "More: `npm run -s context -- <platform>`, `<platform>/<service>` or `<platform>/<service>/<feature>`.",
  ].join("\n");
}

export function serviceMarkdown(v: ServiceView): string {
  return [
    `# ${v.name} \`${v.address}\``, `${v.description}`, `${FACING_LABEL[v.facing].toLowerCase()} · ${v.runtime}${v.style ? ` · style ${v.style}` : ""} · owner ${v.owner}${v.repo ? ` · ${v.repo}` : ""}`, "",
    ...list("Features", v.features.map((f) => `\`${f.address}\` ${f.entry} · ${f.version}: ${f.summary}${f.calls.length ? ` Calls ${f.calls.join(", ")}.` : ""}`)),
    ...list("Resources", v.resources),
    ...list("Functions", v.functions),
    ...list("Uses", v.uses.map((u) => `${u.to}${u.how ? `: ${u.how}` : ""}`)),
    ...list("Called by", v.calledBy),
    ...list("Events", v.events.map((e) => `\`${e.address}\` (${e.channel}): ${e.from.join(", ") || "nobody in the registry"} -> ${e.to.join(", ") || "nobody in the registry"}`)),
  ].join("\n").trimEnd();
}

/** The context for an address above a feature: null for the whole registry, a platform or a service. */
export function contextOf(m: Model, address: Address | null): { data: unknown; markdown: string } {
  if (!address) {
    const l = landscape(m);
    return { data: l, markdown: landscapeMarkdown(l) };
  }
  const e = m.entities[address];
  if (e?.kind === "service") {
    const v = serviceView(m, address);
    return { data: v, markdown: serviceMarkdown(v) };
  }
  if (e?.kind === "platform") {
    const views = e.services.map((s) => serviceView(m, s));
    return { data: { address, name: e.name, owner: e.owner, description: e.description, services: views }, markdown: [`# ${e.name} \`${address}\` · ${e.owner}`, e.description, "", ...views.map((v) => `#${serviceMarkdown(v)}\n`)].join("\n").trimEnd() };
  }
  throw new Error(`${address} is not a platform, service or feature. Run npm run context with no address to list them.`);
}

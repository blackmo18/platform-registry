import { PATTERNS, STYLES, type Pattern } from "../patterns";
import { lineName, lineRows } from "../versions";
import { freezeCommand } from "../commands";
import { libraryOf, scopeOf, type Address } from "../address";
import { BROKER_LABEL } from "../brokers";
import { browseUrl, codeText, inRepo, repoOf, type CodeRef } from "../code-ref";
import type { Variant } from "../kinds";
import type { Client, Entity, EntryPoint, EventEntity, Facing, Feature, FunctionEntity, Library, Missing, Model, Platform, Resource, Service } from "../model/types";
import { urlOf } from "../urls";
import { platformLinks } from "./platform-links";
import type { Info, Reach } from "./types";

/** Details-box content for each kind of entity. One function per kind, all reading only the model. */

export const sourceOf = (e: Entity) => `architecture/${e.source.file}:${e.source.line}`;
/** A step's or group's pattern, as rows of its details box. */
export function patternRows(p: Pattern | undefined): [string, string][] {
  if (!p) return [];
  // The symbol is enough here; `code where` and the brief give the path.
  const named = (n: string) => {
    const symbols = p.parts.find((x) => x.name === n)?.code?.map((c) => c.symbol).filter(Boolean);
    return symbols?.length ? `${n} (${symbols.join(", ")})` : n;
  };
  return [["Pattern", PATTERNS[p.use].name], ["Why", p.why], ...p.roles.map((r): [string, string] => [r.role.replace(/^./, (c) => c.toUpperCase()), r.names.map(named).join(", ")])];
}

/** code links for the details box: the path from the root of the repo, so it can be pasted into a checkout. */
export function codeInfo(m: Model, owner: Address, code: CodeRef[] | undefined, tests?: CodeRef[]): Pick<Info, "code" | "tests"> {
  const repo = repoOf(m.entities, owner);
  const e = m.entities[owner];
  const planned = (e?.kind === "feature" && e.status === "draft") || undefined;
  const links = (refs: CodeRef[]) => refs.map((c) => ({ text: codeText({ ...c, path: inRepo(repo, c) }), href: planned ? undefined : browseUrl(repo, c), planned }));
  return { ...(code?.length ? { code: links(code) } : {}), ...(tests?.length ? { tests: links(tests) } : {}) };
}
const names = (m: Model, list: (string | null)[]) => list.map((a) => (a && m.entities[a]?.name) || a || "—").join(", ") || "—";

/** "Global", "Platform · Student Platform" or "Service · Student Service": who may use a library or resource. */
export function levelOf(m: Model, a: Address): string {
  const sc = scopeOf(a);
  if (!sc || sc.level === "global" || !sc.owner) return "Global";
  return `${sc.level === "platform" ? "Platform" : "Service"} · ${m.entities[sc.owner]?.name ?? sc.owner}`;
}

/**
 * The widest level that may use a function, library or resource. A service's function is for that service only;
 * a library's function goes as far as its library, unless private. Platform resources are shared, so they get none.
 */
export function reachOf(e: Entity): Reach | undefined {
  if (e.kind === "library") return e.level;
  if (e.kind === "resource") return e.service ? "service" : undefined;
  if (e.kind !== "function") return undefined;
  if (!libraryOf(e.address)) return "service";
  return e.visibility === "private" ? "library" : scopeOf(e.address)!.level;
}

/** What a service is called by who may call its endpoints, and who that is. */
export const FACING_LABEL: Record<Facing, string> = { internal: "Internal", platforms: "Platform-facing", client: "Client-facing" };
export const FACING_NOTE: Record<Facing, string> = {
  internal: "only its own platform's services may call it",
  platforms: "services of other platforms may call it",
  client: "client apps and other platforms may call it",
};

/** "public util" in a library, "service function" in a service. */
export const functionType = (fn: FunctionEntity) => `${fn.visibility ?? "service"} ${fn.type}`;

/** Function cards are boxed by level; the box carries the level chip, so the cards don't. */
export const REACH_GROUP: Record<Reach, { title: string; note: string }> = {
  service: { title: "Service functions", note: "Only this service may use them" },
  platform: { title: "Platform functions", note: "Only this platform's services may use them" },
  global: { title: "Global functions", note: "Any platform may use them" },
  library: { title: "Private library functions", note: "Only their own library may use them" },
};
export const REACH_ORDER: Reach[] = ["service", "platform", "global", "library"];

/** The chip a box shows itself: libraries and service resources. Functions get theirs from their group box. */
export const chipOf = (e: Entity): Reach | undefined => (e.kind === "function" ? undefined : reachOf(e));

const REACH_TEXT: Record<Reach, string> = {
  global: "Any platform",
  platform: "Its own platform's services",
  service: "Its own service's features",
  library: "Its own library only",
};

/** True for things only one service may use: its functions, and its own libraries and resources. */
export function isServiceOnly(e: Entity): boolean {
  if (e.kind === "function" && !libraryOf(e.address)) return true;
  return scopeOf(e.address)?.level === "service";
}

/** The colour/icon variant used for an entity. */
export function variantOf(e: Entity, viewer?: { platform?: string }): Variant {
  switch (e.kind) {
    case "resource": return e.type;
    case "service": return viewer?.platform && e.platform !== viewer.platform ? "neighbour" : "service";
    case "event": return "event";
    default: return e.kind;
  }
}

export function platformInfo(m: Model, p: Platform): Info {
  const links = platformLinks(m);
  const uses = [...(links.uses.get(p.address) ?? [])];
  const usedBy = [...(links.usedBy.get(p.address) ?? [])];
  const services = p.services.map((s) => m.entities[s] as Service);
  const facing = (f: Facing) => services.filter((s) => s.facing === f).map((s) => s.name).join(", ") || "—";
  return {
    variant: "platform", title: p.name, description: p.description, source: sourceOf(p),
    rows: [["ID", p.code ?? p.id], ["Version", p.version], ["Owner", p.owner], ["Repository", p.repo ?? "—"], ["Services", services.map((s) => s.name).join(", ")],
      ["Client-facing", facing("client")], ["Platform-facing", facing("platforms")], ["Uses", uses.join(", ") || "—"], ["Used by", usedBy.join(", ") || "—"],
      ...(p.libraries.length ? [["Libraries", names(m, p.libraries)] as [string, string]] : [])],
    action: { label: "Open platform", href: urlOf(p.address) },
  };
}

export function serviceInfo(m: Model, s: Service, viewer?: { platform?: string }): Info {
  return {
    variant: variantOf(s, viewer), title: s.name, description: s.description, source: sourceOf(s),
    rows: [["Platform", m.entities[s.platform]?.name ?? s.platform], ["Facing", `${FACING_LABEL[s.facing]}: ${FACING_NOTE[s.facing]}`], ...(s.provides ? [["Provides", s.provides] as [string, string]] : []),
      ["Code", s.code ?? s.id], ["Version", s.version], ["Owner", s.owner], ["Runtime", s.runtime], ...(s.style ? [["Style", `${STYLES[s.style].name}: ${s.layers.map((l) => l.id).join(", ")}`] as [string, string]] : []), ["Repository", s.repo ?? "—"], ["Features", names(m, s.features)],
      ["Contracts", s.contracts.map((c) => c.split("/").pop()).join(", ") || "—"], ...(s.events.length ? [["Channels", names(m, s.events)] as [string, string]] : []),
      ...(s.resources.length ? [["Own resources", names(m, s.resources)] as [string, string]] : []), ...(s.libraries.length ? [["Own libraries", names(m, s.libraries)] as [string, string]] : [])],
    action: { label: "Open service diagram", href: urlOf(s.address) },
  };
}

export function featureInfo(m: Model, f: Feature): Info {
  const deps = [...new Set(f.steps.flatMap((s) => s.calls.filter((c) => !c.group).map((c) => c.to ?? c.ref)))];
  return {
    variant: "feature", title: lineName(f), description: f.summary, source: sourceOf(f), ...codeInfo(m, f.address, f.code, f.tests), draft: f.status === "draft" || undefined,
    rows: [["Entry", entryLine(f.entry)], ...f.entry.rows.filter(([k]) => k === "Auth" || k === "Runs"), ...(f.entry.fn ? [...(f.entry.inProcess ? [] : [["Function", `${f.entry.fn.name}()`] as [string, string]]), ...f.entry.fn.rows] : []), ["Platform", m.entities[f.platform]?.name ?? f.platform], ["Service", m.entities[f.service]?.name ?? f.service],
      ...lineRows(f), ...(f.entry.line ? [["Contract line", f.entry.line] as [string, string]] : []),
      ["Steps", String(f.steps.length)], ["Depends on", names(m, deps)]],
    action: { label: "Open feature tree", href: urlOf(f.address) },
  };
}

export function functionInfo(m: Model, fn: FunctionEntity): Info {
  const sig = fn.signature;
  return {
    variant: "function", title: fn.name, description: fn.description, source: sourceOf(fn), ...codeInfo(m, fn.address, fn.code),
    rows: [["Type", fn.type], ...(fn.visibility ? [["Visibility", fn.visibility] as [string, string]] : []), ["Essential", fn.essential ? "Yes — everyone should know this one" : "No"], ["Owner", m.entities[fn.owner]?.name ?? fn.owner],
      ["Module", fn.module ?? (m.entities[fn.owner] as Library | undefined)?.module ?? "—"], ...(libraryOf(fn.address) ? [["Level", levelOf(m, fn.address)] as [string, string]] : []),
      ["Usable by", REACH_TEXT[reachOf(fn)!]],
      ["Version", fn.version], ["Used by", `${fn.usedBy.length} step(s)`],
      ...(fn.steps.length ? [["Process", `${fn.steps.length} step(s)`] as [string, string]] : []),
      ...(fn.final ? [["Final", fn.final.changed ? `since ${fn.final.since}, but changed since` : `since ${fn.final.since}`] as [string, string]] : [])],
    ...(fn.final?.changed ? { command: { label: "Accept the change", text: freezeCommand(fn.address), note: "Bump its version first. This writes a new fingerprint, so npm run check stops warning." } } : {}),
    table: { title: "Signature", head: ["", "Name", "Type"], rows: [...sig.input.map((f) => ["in", f.name, f.type]), ...sig.output.map((f) => ["out", f.name, f.type]), ...sig.throws.map((t) => ["throws", t, ""])] },
    action: { label: "Open function", href: urlOf(fn.address) },
  };
}

export function libraryInfo(l: Library, m: Model): Info {
  return {
    variant: "library", title: l.name, description: l.description, source: sourceOf(l),
    rows: [["Module", l.module], ["Level", levelOf(m, l.address)], ...lineRows(l), ["Owner", l.owner], ...(l.repo ? [["Repository", l.repo] as [string, string]] : []), ["Functions", names(m, l.functions)]],
  };
}

export function resourceInfo(m: Model, r: Resource): Info {
  return {
    variant: r.type, title: r.name, source: sourceOf(r),
    rows: [["Type", r.type], ...(r.broker ? [["Broker", BROKER_LABEL[r.broker]] as [string, string]] : []), ["Detail", r.detail ?? "—"], ["Owner", r.owner ?? "—"], ["Platform", m.entities[r.platform]?.name ?? r.platform], ...(r.service ? [["Service only", m.entities[r.service]?.name ?? r.service] as [string, string]] : []), ...lineRows(r), ...(r.events.length ? [["Events", names(m, r.events)] as [string, string]] : [])],
    links: r.ref ? [{ label: `Open ${m.entities[r.ref]?.name ?? r.ref}`, href: urlOf(r.ref) }] : [],
  };
}

export function eventInfo(ev: EventEntity): Info {
  return {
    variant: "event", title: ev.name, description: ev.description, source: sourceOf(ev),
    rows: [["Channel", ev.channel], ["Broker", ev.broker ? BROKER_LABEL[ev.broker] : "—"], ["Messages", ev.messages.join(", ") || "—"], ["Owner sends", ev.sends ? "Yes" : "No"], ["Owner receives", ev.receives ? "Yes" : "No"]],
    table: { title: "Payload", head: ["Field", "Type", "Rule"], rows: ev.fields.map((f) => [f.name, f.type, f.rule ?? ""]) },
  };
}

/** "HTTP · POST /students · registerStudent()", "gRPC · rpc SchoolLookup.GetSchool", "Kafka · consume student.registered". */
export const entryLine = (e: EntryPoint) => (e.missing ? e.label : `${e.badge} · ${e.label}${e.fn && !e.inProcess ? ` · ${e.fn.name}()` : ""}`);

/** The endpoint alone, without the function behind it: another service only ever calls the endpoint. */
export const endpointOf = (e: EntryPoint) => (e.missing || e.inProcess ? e.label : `${e.badge} · ${e.label}`);

/** The colour/icon variant of an entry box. */
export const entryVariant = (e: EntryPoint): Variant =>
  e.missing ? "missing" : ({ http: "endpoint", grpc: "grpc", message: "event", schedule: "schedule", webhook: "webhook", fn: "function" } as const)[e.protocol];

export function clientInfo(m: Model, c: Client): Info {
  return { variant: "client", title: c.name, description: c.detail, source: sourceOf(c), rows: [...lineRows(c), ["Uses", names(m, c.uses.map((u) => u.to))]] };
}

export function missingInfo(miss: Missing): Info {
  return {
    variant: "missing", title: `Missing: ${miss.ref}`,
    description: miss.reason === "not found" ? "This reference points at a file that does not exist." : `This reference cannot be loaded: ${miss.reason}.`,
    rows: [["Reference", miss.ref], ...(miss.didYouMean ? [["Did you mean", miss.didYouMean] as [string, string]] : [])],
    missing: { expectedFile: miss.expectedFile ? `architecture/${miss.expectedFile}` : undefined, createCommand: miss.createCommand, reason: miss.reason },
  };
}

/** Info for any entity, for places that show a mixed list. */
export function infoOf(m: Model, e: Entity, viewer?: { platform?: string }): Info {
  switch (e.kind) {
    case "platform": return platformInfo(m, e);
    case "service": return serviceInfo(m, e, viewer);
    case "feature": return featureInfo(m, e);
    case "function": return functionInfo(m, e);
    case "library": return libraryInfo(e, m);
    case "resource": return resourceInfo(m, e);
    case "event": return eventInfo(e);
    case "client": return clientInfo(m, e);
  }
}

/** A short second line for a node box. */
export function subOf(e: Entity): string | undefined {
  switch (e.kind) {
    case "service": return `${e.code ?? e.id} · ${e.runtime}`;
    case "resource": return [e.broker && BROKER_LABEL[e.broker], e.detail, e.service && "service only"].filter(Boolean).join(" · ") || undefined;
    case "function": return `${functionType(e)} · v${e.version}`;
    case "client": return e.detail;
    case "platform": return `${e.services.length} services · ${e.owner}`;
    case "library": return e.level === "global" ? e.module : `${e.module} · ${e.level} library`;
    case "event": return [e.broker && BROKER_LABEL[e.broker], e.channel].filter(Boolean).join(" · ");
    case "feature": return entryLine(e.entry);
  }
}

import type { Variant } from "../kinds";
import type { Client, Entity, EventEntity, Feature, FunctionEntity, Library, Missing, Model, Platform, Resource, Service } from "../model/types";
import { urlOf } from "../urls";
import type { Info } from "./types";

/** Details-box content for each kind of entity. One function per kind, all reading only the model. */

export const sourceOf = (e: Entity) => `architecture/${e.source.file}:${e.source.line}`;
const names = (m: Model, list: (string | null)[]) => list.map((a) => (a && m.entities[a]?.name) || a || "—").join(", ") || "—";

/** The colour/icon variant used for an entity. */
export function variantOf(e: Entity, viewer?: { platform?: string }): Variant {
  switch (e.kind) {
    case "resource": return e.type;
    case "service": return viewer?.platform && e.platform !== viewer.platform ? "external" : "service";
    case "event": return "event";
    default: return e.kind;
  }
}

export function platformInfo(m: Model, p: Platform, uses: string[], usedBy: string[]): Info {
  const services = p.services.map((s) => m.entities[s] as Service);
  return {
    variant: "platform", title: p.name, description: p.description, source: sourceOf(p),
    rows: [["ID", p.code ?? p.id], ["Version", p.version], ["Owner", p.owner], ["Repository", p.repo ?? "—"], ["Services", services.map((s) => s.name).join(", ")],
      ["Client-facing", services.filter((s) => s.facing === "client").map((s) => s.name).join(", ") || "—"], ["Uses", uses.join(", ") || "—"], ["Used by", usedBy.join(", ") || "—"]],
    action: { label: "Open platform", href: urlOf(p.address) },
  };
}

export function serviceInfo(m: Model, s: Service, viewer?: { platform?: string }): Info {
  return {
    variant: variantOf(s, viewer), title: s.name, description: s.description, source: sourceOf(s),
    rows: [["Platform", m.entities[s.platform]?.name ?? s.platform], ["Exposure", s.facing === "client" ? "Client-facing" : "Internal"], ...(s.provides ? [["Provides", s.provides] as [string, string]] : []),
      ["Code", s.code ?? s.id], ["Version", s.version], ["Owner", s.owner], ["Runtime", s.runtime], ["Repository", s.repo ?? "—"], ["Features", names(m, s.features)], ["Contract", s.contractFile ? `architecture/${s.contractFile}` : "—"]],
    action: { label: "Open service diagram", href: urlOf(s.address) },
  };
}

export function featureInfo(m: Model, f: Feature): Info {
  const op = f.operation;
  const deps = [...new Set(f.steps.flatMap((s) => s.calls.map((c) => c.to ?? c.ref)))];
  return {
    variant: "feature", title: f.name, description: f.summary, source: sourceOf(f),
    rows: [["Endpoint", op ? `${op.method} ${op.path}` : f.trigger ? `on ${f.trigger.event ?? f.trigger.ref}` : "—"], ["Auth", op?.auth ?? "—"], ["Service", m.entities[f.service]?.name ?? f.service],
      ["Version", f.version], ["Steps", String(f.steps.length)], ["Depends on", names(m, deps)]],
    action: { label: "Open feature tree", href: urlOf(f.address) },
  };
}

export function functionInfo(m: Model, fn: FunctionEntity): Info {
  const sig = fn.signature;
  return {
    variant: "function", title: fn.name, description: fn.description, source: sourceOf(fn),
    rows: [["Type", fn.type], ["Visibility", fn.visibility], ["Essential", fn.essential ? "Yes — everyone should know this one" : "No"], ["Owner", m.entities[fn.owner]?.name ?? fn.owner],
      ["Module", fn.module ?? (m.entities[fn.owner] as Library | undefined)?.module ?? "—"], ["Version", fn.version], ["Used by", `${fn.usedBy.length} step(s)`]],
    table: { title: "Signature", head: ["", "Name", "Type"], rows: [...sig.input.map((f) => ["in", f.name, f.type]), ...sig.output.map((f) => ["out", f.name, f.type]), ...sig.throws.map((t) => ["throws", t, ""])] },
    action: { label: "Open function", href: urlOf(fn.address) },
  };
}

export function libraryInfo(l: Library, m: Model): Info {
  return {
    variant: "library", title: l.name, description: l.description, source: sourceOf(l),
    rows: [["Module", l.module], ["Version", l.version], ["Owner", l.owner], ["Functions", names(m, l.functions)]],
  };
}

export function resourceInfo(m: Model, r: Resource): Info {
  return {
    variant: r.type, title: r.name, source: sourceOf(r),
    rows: [["Type", r.type], ["Detail", r.detail ?? "—"], ["Owner", r.owner ?? "—"], ["Platform", m.entities[r.platform]?.name ?? r.platform], ["Version", r.version], ...(r.events.length ? [["Events", names(m, r.events)] as [string, string]] : [])],
    links: r.ref ? [{ label: `Open ${m.entities[r.ref]?.name ?? r.ref}`, href: urlOf(r.ref) }] : [],
  };
}

export function eventInfo(ev: EventEntity): Info {
  return { variant: "event", title: ev.name, description: ev.description, source: sourceOf(ev), table: { title: "Payload", head: ["Field", "Type", "Rule"], rows: ev.fields.map((f) => [f.name, f.type, f.rule ?? ""]) } };
}

export function clientInfo(m: Model, c: Client): Info {
  return { variant: "client", title: c.name, description: c.detail, source: sourceOf(c), rows: [["Version", c.version], ["Uses", names(m, c.uses.map((u) => u.to))]] };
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
    case "platform": return platformInfo(m, e, [], []);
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
    case "resource": return e.detail;
    case "function": return `${e.visibility} ${e.type} · v${e.version}`;
    case "client": return e.detail;
    case "platform": return `${e.services.length} services · ${e.owner}`;
    case "library": return e.module;
    case "event": return "event";
    case "feature": return e.operation ? `${e.operation.method} ${e.operation.path}` : undefined;
  }
}

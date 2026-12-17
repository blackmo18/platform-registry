import { addr, type Address } from "../address";
import type { FileKind } from "./schemas";

/** What a file is, judged only from where it sits in the architecture folder. */
export type FileRole =
  | { role: "entity"; kind: FileKind; address: Address; idFromPath: string }
  | { role: "openapi"; service: Address }
  | { role: "event"; address: Address; service: Address; idFromPath: string }
  | { role: "signatures"; owner: Address }
  | { role: "unknown" };

const YAML = "(?:yaml|yml)";
const SEG = "([^/]+)";

const RULES: [RegExp, (m: RegExpMatchArray) => FileRole][] = [
  [new RegExp(`^platforms/${SEG}/platform\\.${YAML}$`), (m) => ({ role: "entity", kind: "platform", address: addr.platform(m[1]), idFromPath: m[1] })],
  [new RegExp(`^platforms/${SEG}/resources/${SEG}\\.${YAML}$`), (m) => ({ role: "entity", kind: "resource", address: addr.resource(m[1], m[2]), idFromPath: m[2] })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/service\\.${YAML}$`), (m) => ({ role: "entity", kind: "service", address: addr.service(m[1], m[2]), idFromPath: m[2] })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/features/${SEG}\\.${YAML}$`), (m) => ({ role: "entity", kind: "feature", address: addr.feature(m[1], m[2], m[3]), idFromPath: m[3] })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/functions/${SEG}\\.${YAML}$`), (m) => ({ role: "entity", kind: "function", address: addr.serviceFunction(m[1], m[2], m[3]), idFromPath: m[3] })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/api\\.openapi\\.${YAML}$`), (m) => ({ role: "openapi", service: addr.service(m[1], m[2]) })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/events/${SEG}\\.schema\\.json$`), (m) => ({ role: "event", address: addr.event(m[1], m[2], m[3]), service: addr.service(m[1], m[2]), idFromPath: m[3] })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/${SEG}\\.contract\\.${YAML}$`), (m) => ({ role: "signatures", owner: addr.service(m[1], m[2]) })],
  [new RegExp(`^libraries/${SEG}/library\\.${YAML}$`), (m) => ({ role: "entity", kind: "library", address: addr.library(m[1]), idFromPath: m[1] })],
  [new RegExp(`^libraries/${SEG}/functions/${SEG}\\.${YAML}$`), (m) => ({ role: "entity", kind: "function", address: addr.libraryFunction(m[1], m[2]), idFromPath: m[2] })],
  [new RegExp(`^libraries/${SEG}/${SEG}\\.contract\\.${YAML}$`), (m) => ({ role: "signatures", owner: addr.library(m[1]) })],
  [new RegExp(`^clients/${SEG}\\.${YAML}$`), (m) => ({ role: "entity", kind: "client", address: addr.client(m[1]), idFromPath: m[1] })],
];

export function classify(relPath: string): FileRole {
  for (const [re, make] of RULES) {
    const m = relPath.match(re);
    if (m) return make(m);
  }
  return { role: "unknown" };
}

/** Folders that must hold an entity file, keyed by the entity file they need. */
export function requiredParents(relPath: string): string[] {
  const p = relPath.split("/");
  const out: string[] = [];
  if (p[0] === "platforms" && p.length > 2) out.push(`platforms/${p[1]}/platform.yaml`);
  if (p[0] === "platforms" && p[2] === "services" && p.length > 4) out.push(`platforms/${p[1]}/services/${p[3]}/service.yaml`);
  if (p[0] === "libraries" && p.length > 2) out.push(`libraries/${p[1]}/library.yaml`);
  return out.filter((f) => f !== relPath);
}

export const LAYOUT_HELP =
  "Files must follow the folder layout: platforms/<p>/platform.yaml, platforms/<p>/resources/<r>.yaml, " +
  "platforms/<p>/services/<s>/{service.yaml, api.openapi.yaml, features/<f>.yaml, functions/<fn>.yaml, events/<e>.schema.json}, " +
  "libraries/<l>/{library.yaml, functions/<fn>.yaml}, clients/<c>.yaml.";

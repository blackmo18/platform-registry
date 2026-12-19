import { addr, withVersion, type Address } from "../address";
import type { FileKind } from "./schemas";

/** What a file is, judged only from where it sits in the architecture folder. */
export type FileRole =
  | { role: "entity"; kind: FileKind; address: Address; idFromPath: string; major?: number }
  | { role: "openapi"; service: Address; major: number }
  | { role: "grpc"; service: Address; major: number }
  | { role: "asyncapi"; service: Address; major: number }
  | { role: "legacy-event" }
  | { role: "moved"; to: string }
  | { role: "registry" }
  | { role: "signatures"; owner: Address }
  | { role: "unknown" };

const YAML = "(?:yaml|yml)";
const SEG = "([^/]+)";
/** A version folder: v1, v2, … */
const LINE = "v(0|[1-9]\\d*)";

/** `withVersion` for an address built from path parts, with the line taken from the folder name. */
const line = (a: Address, n: string) => withVersion(a, Number(n));
const moved = (to: string): FileRole => ({ role: "moved", to });

const RULES: [RegExp, (m: RegExpMatchArray) => FileRole][] = [
  [new RegExp(`^registry\\.${YAML}$`), () => ({ role: "registry" })],
  [new RegExp(`^platforms/${SEG}/platform\\.${YAML}$`), (m) => ({ role: "entity", kind: "platform", address: addr.platform(m[1]), idFromPath: m[1] })],
  [new RegExp(`^platforms/${SEG}/resources/${SEG}/${LINE}/resource\\.${YAML}$`), (m) => ({ role: "entity", kind: "resource", address: line(addr.resource(m[1], m[2]), m[3]), idFromPath: m[2], major: Number(m[3]) })],
  [new RegExp(`^platforms/${SEG}/resources/${SEG}\\.${YAML}$`), (m) => moved(`platforms/${m[1]}/resources/${m[2]}/v1/resource.yaml`)],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/service\\.${YAML}$`), (m) => ({ role: "entity", kind: "service", address: addr.service(m[1], m[2]), idFromPath: m[2] })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/features/${SEG}/${LINE}/feature\\.${YAML}$`), (m) => ({ role: "entity", kind: "feature", address: line(addr.feature(m[1], m[2], m[3]), m[4]), idFromPath: m[3], major: Number(m[4]) })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/features/${SEG}\\.${YAML}$`), (m) => moved(`platforms/${m[1]}/services/${m[2]}/features/${m[3]}/v1/feature.yaml`)],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/functions/${SEG}\\.${YAML}$`), (m) => ({ role: "entity", kind: "function", address: addr.serviceFunction(m[1], m[2], m[3]), idFromPath: m[3] })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/resources/${SEG}/${LINE}/resource\\.${YAML}$`), (m) => ({ role: "entity", kind: "resource", address: line(addr.serviceResource(m[1], m[2], m[3]), m[4]), idFromPath: m[3], major: Number(m[4]) })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/resources/${SEG}\\.${YAML}$`), (m) => moved(`platforms/${m[1]}/services/${m[2]}/resources/${m[3]}/v1/resource.yaml`)],
  ...libraryRules(`platforms/${SEG}/services/${SEG}/libraries`, (m) => addr.serviceLibrary(m[1], m[2], m[3]), 3),
  ...libraryRules(`platforms/${SEG}/libraries`, (m) => addr.platformLibrary(m[1], m[2]), 2),
  [new RegExp(`^platforms/${SEG}/services/${SEG}/contracts/${LINE}/api\\.openapi\\.${YAML}$`), (m) => ({ role: "openapi", service: addr.service(m[1], m[2]), major: Number(m[3]) })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/contracts/${LINE}/${SEG}\\.proto$`), (m) => ({ role: "grpc", service: addr.service(m[1], m[2]), major: Number(m[3]) })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/contracts/${LINE}/asyncapi\\.${YAML}$`), (m) => ({ role: "asyncapi", service: addr.service(m[1], m[2]), major: Number(m[3]) })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/(api\\.openapi\\.${YAML}|asyncapi\\.${YAML}|[^/]+\\.proto)$`), (m) => moved(`platforms/${m[1]}/services/${m[2]}/contracts/v1/${m[3]}`)],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/events/${SEG}\\.schema\\.json$`), () => ({ role: "legacy-event" })],
  [new RegExp(`^platforms/${SEG}/services/${SEG}/${SEG}\\.contract\\.${YAML}$`), (m) => ({ role: "signatures", owner: addr.service(m[1], m[2]) })],
  ...libraryRules("libraries", (m) => addr.library(m[1]), 1),
  [new RegExp(`^clients/${SEG}/${LINE}/client\\.${YAML}$`), (m) => ({ role: "entity", kind: "client", address: line(addr.client(m[1]), m[2]), idFromPath: m[1], major: Number(m[2]) })],
  [new RegExp(`^clients/${SEG}\\.${YAML}$`), (m) => moved(`clients/${m[1]}/v1/client.yaml`)],
];

/**
 * A library folder holds one folder per line: <home>/<l>/v<n>/{library.yaml, functions/<fn>.yaml, <x>.contract.yaml}.
 * `id` is the index of the library id among the match groups; the line follows it.
 */
function libraryRules(home: string, library: (m: RegExpMatchArray) => Address, id: number): [RegExp, (m: RegExpMatchArray) => FileRole][] {
  const lib = (m: RegExpMatchArray) => line(library(m), m[id + 1]);
  const flat = (m: RegExpMatchArray, rest: string) => moved(`${m[0].split("/").slice(0, -rest.split("/").length).join("/")}/v1/${rest}`);
  return [
    [new RegExp(`^${home}/${SEG}/${LINE}/library\\.${YAML}$`), (m) => ({ role: "entity", kind: "library", address: lib(m), idFromPath: m[id], major: Number(m[id + 1]) })],
    [new RegExp(`^${home}/${SEG}/${LINE}/functions/${SEG}\\.${YAML}$`), (m) => ({ role: "entity", kind: "function", address: addr.functionIn(lib(m), m[id + 2]), idFromPath: m[id + 2] })],
    [new RegExp(`^${home}/${SEG}/${LINE}/${SEG}\\.contract\\.${YAML}$`), (m) => ({ role: "signatures", owner: lib(m) })],
    [new RegExp(`^${home}/${SEG}/library\\.${YAML}$`), (m) => flat(m, m[0].split("/").pop()!)],
    [new RegExp(`^${home}/${SEG}/functions/${SEG}\\.${YAML}$`), (m) => flat(m, `functions/${m[0].split("/").pop()!}`)],
    [new RegExp(`^${home}/${SEG}/${SEG}\\.contract\\.${YAML}$`), (m) => flat(m, m[0].split("/").pop()!)],
  ];
}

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
  const isLine = (seg?: string) => !!seg && /^v(0|[1-9]\d*)$/.test(seg);
  if (p[0] === "platforms" && p.length > 2) out.push(`platforms/${p[1]}/platform.yaml`);
  if (p[0] === "platforms" && p[2] === "services" && p.length > 4) out.push(`platforms/${p[1]}/services/${p[3]}/service.yaml`);
  if (p[0] === "libraries" && isLine(p[2]) && p.length > 4) out.push(`libraries/${p[1]}/${p[2]}/library.yaml`);
  if (p[0] === "platforms" && p[2] === "libraries" && isLine(p[4]) && p.length > 6) out.push(`platforms/${p[1]}/libraries/${p[3]}/${p[4]}/library.yaml`);
  if (p[0] === "platforms" && p[2] === "services" && p[4] === "libraries" && isLine(p[6]) && p.length > 8) out.push(`platforms/${p[1]}/services/${p[3]}/libraries/${p[5]}/${p[6]}/library.yaml`);
  return out.filter((f) => f !== relPath);
}

export const LAYOUT_HELP =
  "Files must follow the folder layout: registry.yaml, platforms/<p>/platform.yaml, platforms/<p>/resources/<r>/v<n>/resource.yaml, " +
  "platforms/<p>/libraries/<l>/v<n>/{library.yaml, functions/<fn>.yaml}, " +
  "platforms/<p>/services/<s>/{service.yaml, contracts/v<n>/{api.openapi.yaml, <name>.proto, asyncapi.yaml}, features/<f>/v<n>/feature.yaml, functions/<fn>.yaml, resources/<r>/v<n>/resource.yaml, libraries/<l>/v<n>/…}, " +
  "libraries/<l>/v<n>/{library.yaml, functions/<fn>.yaml}, clients/<c>/v<n>/client.yaml.";

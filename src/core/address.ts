/**
 * Addresses are the one naming scheme shared by folders, YAML references, URLs and node ids.
 *
 *   platform          school
 *   service           school/roster
 *   feature           school/roster/enroll
 *   service function  school/roster/fn/map-enrollment
 *   event             school/roster/ev/student-enrolled
 *   resource          school/res/roster-db
 *   library           lib/shared
 *   library function  lib/shared/validate-uuid
 *   client            client/web
 */
export type EntityKind = "platform" | "service" | "feature" | "function" | "library" | "resource" | "client" | "event";

export type Address = string;

export const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Segments with a fixed meaning; they cannot be used as ids. */
export const RESERVED_IDS = new Set(["fn", "ev", "res", "lib", "client"]);

export const addr = {
  platform: (p: string) => p,
  service: (p: string, s: string) => `${p}/${s}`,
  feature: (p: string, s: string, f: string) => `${p}/${s}/${f}`,
  serviceFunction: (p: string, s: string, fn: string) => `${p}/${s}/fn/${fn}`,
  event: (p: string, s: string, e: string) => `${p}/${s}/ev/${e}`,
  resource: (p: string, r: string) => `${p}/res/${r}`,
  library: (l: string) => `lib/${l}`,
  libraryFunction: (l: string, fn: string) => `lib/${l}/${fn}`,
  client: (c: string) => `client/${c}`,
};

/** Works out what kind of entity an address names, from its shape alone. */
export function kindOf(a: Address): EntityKind | null {
  const p = a.split("/");
  if (p[0] === "client") return p.length === 2 ? "client" : null;
  if (p[0] === "lib") return p.length === 2 ? "library" : p.length === 3 ? "function" : null;
  if (p.length === 1) return "platform";
  if (p[1] === "res") return p.length === 3 ? "resource" : null;
  if (p.length === 2) return "service";
  if (p.length === 3) return "feature";
  if (p.length === 4 && p[2] === "fn") return "function";
  if (p.length === 4 && p[2] === "ev") return "event";
  return null;
}

/** The file an address is expected to live in, relative to the architecture folder. */
export function expectedFile(a: Address): string | null {
  const p = a.split("/");
  switch (kindOf(a)) {
    case "platform": return `platforms/${p[0]}/platform.yaml`;
    case "service": return `platforms/${p[0]}/services/${p[1]}/service.yaml`;
    case "feature": return `platforms/${p[0]}/services/${p[1]}/features/${p[2]}.yaml`;
    case "event": return `platforms/${p[0]}/services/${p[1]}/events/${p[3]}.schema.json`;
    case "resource": return `platforms/${p[0]}/resources/${p[2]}.yaml`;
    case "library": return `libraries/${p[1]}/library.yaml`;
    case "client": return `clients/${p[1]}.yaml`;
    case "function": return p[0] === "lib" ? `libraries/${p[1]}/functions/${p[2]}.yaml` : `platforms/${p[0]}/services/${p[1]}/functions/${p[3]}.yaml`;
    default: return null;
  }
}

/** The scaffolding command that creates the entity at this address. */
export function createCommand(a: Address): string | null {
  const k = kindOf(a);
  return k && k !== "event" ? `npm run new -- ${k} ${a}` : null;
}

/** The platform an address belongs to, or null for libraries and clients. */
export function platformOf(a: Address): string | null {
  const head = a.split("/")[0];
  return head === "lib" || head === "client" ? null : head;
}

/** The service an address belongs to (`p/s`), or null. */
export function serviceOf(a: Address): Address | null {
  const p = a.split("/");
  const k = kindOf(a);
  if (k === "service") return a;
  if (k === "feature" || ((k === "function" || k === "event") && p[0] !== "lib")) return `${p[0]}/${p[1]}`;
  return null;
}

export type RefScope = { platform?: string; service?: string };

/**
 * Turns a reference written in YAML into candidate addresses, most specific first.
 * - `school/res/roster-db`, `lib/shared/x`: already absolute.
 * - `fn/x`, `ev/x`, `res/x`: relative to the current service or platform.
 * - a bare id like `roster-db`: a resource, function or event of the current scope, or a service of the platform.
 */
export function candidates(ref: string, scope: RefScope): Address[] {
  const r = ref.trim();
  const { platform: p, service: s } = scope;
  if (r.includes("/")) {
    const [head, ...rest] = r.split("/");
    if (head === "fn" && p && s && rest.length === 1) return [addr.serviceFunction(p, s, rest[0])];
    if (head === "ev" && p && s && rest.length === 1) return [addr.event(p, s, rest[0])];
    if (head === "res" && p && rest.length === 1) return [addr.resource(p, rest[0])];
    return [r];
  }
  const out: Address[] = [];
  if (p) out.push(addr.resource(p, r));
  if (p && s) out.push(addr.serviceFunction(p, s, r), addr.event(p, s, r));
  if (p) out.push(addr.service(p, r));
  out.push(r); // a platform
  return out;
}

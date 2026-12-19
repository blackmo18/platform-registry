/**
 * Addresses are the one naming scheme shared by folders, YAML references, URLs and node ids.
 *
 *   platform          school
 *   service           school/roster
 *   feature           school/roster/enroll
 *   service function  school/roster/fn/map-enrollment
 *   event             school/roster/ev/student-enrolled
 *   resource          school/res/roster-db          (platform level)
 *                     school/roster/res/cache       (service level)
 *   library           lib/shared                    (global level)
 *                     school/lib/rules              (platform level)
 *                     school/roster/lib/rules       (service level)
 *   library function  <library>/<fn>, e.g. lib/shared/validate-uuid
 *   client            client/web
 *
 * A versioned entity (feature, resource, library, client) adds `@v<major>` to its own segment:
 * `school/roster/enroll@v1`, `school/res/roster-db@v2`, `client/web@v1`, `lib/shared@v2`. A library's
 * functions carry their library's line: `lib/shared@v2/validate-uuid`. The bare address is the line its
 * parent file lists as the default (service.yaml, platform.yaml or registry.yaml); `@v<n>` names any line.
 * Contract lines work the same way for events: `school/roster/ev/student-enrolled@v1`.
 *
 * Libraries and resources are scoped by where their folder sits: a global library may be used anywhere,
 * a platform one by that platform's services, a service one by that service's features.
 */
export type EntityKind = "platform" | "service" | "feature" | "function" | "library" | "resource" | "client" | "event";

export type Address = string;

export const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Segments with a fixed meaning; they cannot be used as ids. */
export const RESERVED_IDS = new Set(["fn", "ev", "res", "lib", "client"]);

/** `@v<n>` at the end of a segment. */
const VERSION = /@v(\d+)(?=\/|$)/;

/** The address without any `@v<n>`: the entity's bare address. */
export const withoutVersion = (a: Address): Address => a.replace(new RegExp(VERSION.source, "g"), "");
/** The major line an address names, or null for a bare address. */
export function versionOf(a: Address): number | null {
  const m = a.match(VERSION);
  return m ? Number(m[1]) : null;
}
/**
 * A versioned address: `withVersion("s/r/enroll", 2)` is `s/r/enroll@v2`. A library function takes the
 * line on its library's segment: `withVersion("lib/shared/x", 2)` is `lib/shared@v2/x`.
 */
export function withVersion(a: Address, major: number): Address {
  const bare = withoutVersion(a);
  if (!isLibraryFunction(bare)) return `${bare}@v${major}`;
  const p = bare.split("/");
  p[p.length - 2] = `${p[p.length - 2]}@v${major}`;
  return p.join("/");
}
/** Kinds whose folder holds one subfolder per major line, listed by their parent file. */
export const VERSIONED_KINDS: readonly EntityKind[] = ["feature", "resource", "library", "client"];

export const addr = {
  platform: (p: string) => p,
  service: (p: string, s: string) => `${p}/${s}`,
  feature: (p: string, s: string, f: string) => `${p}/${s}/${f}`,
  serviceFunction: (p: string, s: string, fn: string) => `${p}/${s}/fn/${fn}`,
  event: (p: string, s: string, e: string) => `${p}/${s}/ev/${e}`,
  resource: (p: string, r: string) => `${p}/res/${r}`,
  serviceResource: (p: string, s: string, r: string) => `${p}/${s}/res/${r}`,
  library: (l: string) => `lib/${l}`,
  platformLibrary: (p: string, l: string) => `${p}/lib/${l}`,
  serviceLibrary: (p: string, s: string, l: string) => `${p}/${s}/lib/${l}`,
  libraryFunction: (l: string, fn: string) => `lib/${l}/${fn}`,
  /** A function inside any library, given the library's address. */
  functionIn: (library: Address, fn: string) => `${library}/${fn}`,
  client: (c: string) => `client/${c}`,
};

/** Works out what kind of entity an address names, from its shape alone. */
export function kindOf(a: Address): EntityKind | null {
  const p = withoutVersion(a).split("/");
  if (p[0] === "client") return p.length === 2 ? "client" : null;
  if (p[0] === "lib") return p.length === 2 ? "library" : p.length === 3 ? "function" : null;
  if (p.length === 1) return "platform";
  if (p[1] === "res") return p.length === 3 ? "resource" : null;
  if (p[1] === "lib") return p.length === 3 ? "library" : p.length === 4 ? "function" : null;
  if (p.length === 2) return "service";
  if (p.length === 3) return "feature";
  if (p[2] === "res") return p.length === 4 ? "resource" : null;
  if (p[2] === "lib") return p.length === 4 ? "library" : p.length === 5 ? "function" : null;
  if (p.length === 4 && p[2] === "fn") return "function";
  if (p.length === 4 && p[2] === "ev") return "event";
  return null;
}

export type ScopeLevel = "global" | "platform" | "service";

/**
 * Who may use a library, a library function or a resource, judged from where it is declared.
 * `owner` is the platform or service it belongs to; null for global libraries. Other kinds: null.
 */
export function scopeOf(a: Address): { level: ScopeLevel; owner: Address | null } | null {
  const k = kindOf(a);
  const p = a.split("/");
  if (k !== "library" && k !== "resource" && !(k === "function" && isLibraryFunction(a))) return null;
  if (p[0] === "lib") return { level: "global", owner: null };
  if (p[1] === "lib" || p[1] === "res") return { level: "platform", owner: p[0] };
  return { level: "service", owner: `${p[0]}/${p[1]}` };
}

/** True for a function that lives in a library (at any level), not directly in a service. */
export function isLibraryFunction(a: Address): boolean {
  const p = withoutVersion(a).split("/");
  return kindOf(a) === "function" && (p[0] === "lib" || p[1] === "lib" || p[2] === "lib");
}

/** The library a library function belongs to. */
export function libraryOf(fn: Address): Address | null {
  return isLibraryFunction(fn) ? fn.split("/").slice(0, -1).join("/") : null;
}

/** The folder that holds a library's lines (`libraries/shared`), relative to the architecture folder. */
export function libraryHome(library: Address): string {
  const p = withoutVersion(library).split("/");
  if (p[0] === "lib") return `libraries/${p[1]}`;
  if (p[1] === "lib") return `platforms/${p[0]}/libraries/${p[2]}`;
  return `platforms/${p[0]}/services/${p[1]}/libraries/${p[3]}`;
}
/**
 * The folder of one line of a library (`libraries/shared/v2`). A bare address gives v0, where
 * npm run new starts; the line a parent lists may be another one.
 */
export function libraryDir(library: Address): string {
  return `${libraryHome(library)}/v${versionOf(library) ?? 0}`;
}

/** The file an address is expected to live in, relative to the architecture folder. */
export function expectedFile(a: Address): string | null {
  const p = withoutVersion(a).split("/");
  // A bare address has no line of its own; v0 is where npm run new starts one.
  const line = versionOf(a) ?? 0;
  switch (kindOf(a)) {
    case "platform": return `platforms/${p[0]}/platform.yaml`;
    case "service": return `platforms/${p[0]}/services/${p[1]}/service.yaml`;
    case "feature": return `platforms/${p[0]}/services/${p[1]}/features/${p[2]}/v${line}/feature.yaml`;
    case "event": return `platforms/${p[0]}/services/${p[1]}/contracts/v${versionOf(a) ?? 1}/asyncapi.yaml`;
    case "resource": return p[1] === "res" ? `platforms/${p[0]}/resources/${p[2]}/v${line}/resource.yaml` : `platforms/${p[0]}/services/${p[1]}/resources/${p[3]}/v${line}/resource.yaml`;
    case "library": return `${libraryDir(a)}/library.yaml`;
    case "client": return `clients/${p[1]}/v${line}/client.yaml`;
    case "function": return isLibraryFunction(a) ? `${libraryDir(libraryOf(a)!)}/functions/${p[p.length - 1]}.yaml` : `platforms/${p[0]}/services/${p[1]}/functions/${p[3]}.yaml`;
    default: return null;
  }
}

/** The root file that lists clients and global libraries, relative to the architecture folder. */
export const REGISTRY_FILE = "registry.yaml";

/**
 * Where a versioned entity is listed, and so loaded: its parent file, the map in it, and its id there.
 * `parent` is the parent entity's address, or `registry` for registry.yaml. Null for other kinds.
 */
export function listedIn(a: Address): { parent: Address | "registry"; file: string; key: "features" | "resources" | "libraries" | "clients"; id: string } | null {
  const bare = withoutVersion(a);
  const p = bare.split("/");
  const id = p[p.length - 1];
  const service = (pl: string, s: string) => ({ parent: addr.service(pl, s), file: `platforms/${pl}/services/${s}/service.yaml` });
  const platform = (pl: string) => ({ parent: addr.platform(pl), file: `platforms/${pl}/platform.yaml` });
  const registry = { parent: "registry" as const, file: REGISTRY_FILE };
  switch (kindOf(bare)) {
    case "feature": return { ...service(p[0], p[1]), key: "features", id };
    case "resource": return { ...(p[1] === "res" ? platform(p[0]) : service(p[0], p[1])), key: "resources", id };
    case "library": return { ...(p[0] === "lib" ? registry : p[1] === "lib" ? platform(p[0]) : service(p[0], p[1])), key: "libraries", id };
    case "client": return { ...registry, key: "clients", id };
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
  const p = withoutVersion(a).split("/");
  const k = kindOf(a);
  if (k === "service") return withoutVersion(a);
  if (k === "feature" || k === "event") return `${p[0]}/${p[1]}`;
  if (k === "function" || k === "library" || k === "resource") return scopeOf(a)?.level === "platform" || p[0] === "lib" ? null : `${p[0]}/${p[1]}`;
  return null;
}

export type RefScope = { platform?: string; service?: string };

/**
 * Turns a reference written in YAML into candidate addresses, most specific first.
 * - `school/res/roster-db`: already absolute.
 * - `fn/x`, `ev/x`: relative to the current service.
 * - `res/x`, `lib/l`, `lib/l/fn`: the nearest scope first: the current service, then its platform, then (libraries) global.
 * - a bare id like `roster-db`: a resource, function or event of the current scope, or a service of the platform.
 */
export function candidates(ref: string, scope: RefScope): Address[] {
  // A pinned line (`register@v1`, `ev/x@v2`) is looked up like the bare reference, then pinned again.
  const v = versionOf(ref.trim());
  if (v !== null) return candidates(withoutVersion(ref), scope).map((c) => withVersion(c, v));
  const r = ref.trim();
  const { platform: p, service: s } = scope;
  if (r.includes("/")) {
    const [head, ...rest] = r.split("/");
    if (head === "fn" && p && s && rest.length === 1) return [addr.serviceFunction(p, s, rest[0])];
    if (head === "ev" && p && s && rest.length === 1) return [addr.event(p, s, rest[0])];
    if (head === "res" && p && rest.length === 1) return [...(s ? [addr.serviceResource(p, s, rest[0])] : []), addr.resource(p, rest[0])];
    if (head === "lib" && (rest.length === 1 || rest.length === 2)) {
      const tail = rest.join("/");
      return [...(p && s ? [`${p}/${s}/lib/${tail}`] : []), ...(p ? [`${p}/lib/${tail}`] : []), r];
    }
    return [r];
  }
  const out: Address[] = [];
  if (p && s) out.push(addr.serviceResource(p, s, r));
  if (p) out.push(addr.resource(p, r));
  if (p && s) out.push(addr.serviceFunction(p, s, r), addr.event(p, s, r));
  if (p) out.push(addr.service(p, r));
  out.push(r); // a platform
  return out;
}

import { PATTERNS, readPattern, STYLES } from "../patterns";
import { addr, candidates, ID_PATTERN, listedIn, REGISTRY_FILE, VERSIONED_KINDS, versionOf, withVersion, withoutVersion, createCommand, expectedFile, kindOf, libraryOf, platformOf, scopeOf, serviceOf, type Address, type EntityKind, type RefScope } from "../address";
import { BROKER_LABEL, brokerOf, subscribesTo } from "../brokers";
import type { GrpcContract } from "../contracts/types";
import { ENTRY_KINDS, entryFn, protocolOf, type Contracts, type ModelContext } from "../entry";
import { closest, slug } from "../text";
import { parseArm } from "./arms";
import { consumedBy, effectOfStatement, emitsOf, guessEffect, looksLike, needsEffect } from "./effects";
import { functionFingerprint, stableStringify } from "./fingerprint";
import { checkFlow, flowOf } from "./flow";
import { requiredParents } from "./files";
import type { ParsedFile } from "./parse";
import { positionOf } from "./positions";
import type { ClientDoc, FeatureDoc, OutcomeDoc, FunctionDoc, LibraryDoc, PlatformDoc, ResourceDoc, ServiceDoc, StepDoc } from "./schemas";
import type { Call, Client, Diagnostic, FlowNode, Entity, EventEntity, Feature, Status, VersionRef, Field, FunctionEntity, Group, Library, Missing, Model, Payload, Platform, Resource, Service, Step, Use } from "./types";
import { numbered } from "./types";

type EntityFile = Extract<ParsedFile, { role: "entity" }>;

/** The order rows read in an Outcome box, whichever source they come from. */
const OUTCOME_ORDER = ["Reply", "Signature", "Ack", "Idempotency", "Retry", "Sender retries", "Dead letter", "Consumer group", "If still running"];

/** Which kinds each kind of reference may point at. */
export const TARGETS = {
  call: ["resource", "service", "function", "feature", "event"],
  use: ["resource", "service", "function", "feature", "event"],
  clientUse: ["service"],
  resourceRef: ["service", "platform"],
  queueEvent: ["event"],
} satisfies Record<string, EntityKind[]>;

/**
 * Builds the linked model from every parsed file: folders give parents, references are resolved,
 * and every problem becomes a diagnostic with a file and line. Pure: no file system access.
 */
export function link(files: ParsedFile[]): Model {
  const diagnostics: Diagnostic[] = files.flatMap((f) => f.diagnostics);
  const present = new Set(files.map((f) => f.file));
  const entities: Record<Address, Entity> = {};
  const rejected = new Map<string, string>(); // address → file, for entity files that failed validation (keyed by file while collecting)
  const docs = new Map<Address, EntityFile>();

  // Folders without their entity file: report once, and leave their children out of the model.
  const orphaned = new Set<string>();
  const reportedMissingParents = new Set<string>();
  for (const f of files) {
    for (const parent of requiredParents(f.file)) {
      if (present.has(parent) || present.has(parent.replace(/\.yaml$/, ".yml"))) continue;
      orphaned.add(f.file);
      if (reportedMissingParents.has(parent)) continue;
      reportedMissingParents.add(parent);
      const children = files.filter((x) => requiredParents(x.file).includes(parent)).map((x) => x.file);
      diagnostics.push({
        severity: "error", group: "Missing files", file: parent, line: 1, col: 1,
        message: `Missing ${parent}. The folder has files but no entity file, so ${children.length} file(s) in it are not loaded: ${children.slice(0, 4).join(", ")}${children.length > 4 ? ", …" : ""}.`,
        hint: `Create it: ${createCommandForFile(parent) ?? "add the file"}`,
      });
    }
  }

  for (const f of files) {
    if (f.role !== "entity" || orphaned.has(f.file)) continue;
    if (!f.doc) rejected.set(f.file, f.address);
  }
  // Files whose parent entity file was rejected are left out too: a service cannot exist without its platform.
  const rejectedFiles = new Map(rejected); // file → address
  rejected.clear();
  for (const [file, address] of rejectedFiles) rejected.set(address, file);
  const blockedBy = new Map<string, string[]>();
  for (const f of files) {
    if (orphaned.has(f.file)) continue;
    const bad = requiredParents(f.file).find((p) => rejectedFiles.has(p));
    if (bad) {
      orphaned.add(f.file);
      blockedBy.set(bad, [...(blockedBy.get(bad) ?? []), f.file]);
    } else if (f.role === "entity" && f.doc) docs.set(f.address, f);
  }
  const blockedEntities = new Map<Address, string>();
  for (const f of files) if (f.role === "entity" && orphaned.has(f.file)) blockedEntities.set(f.address, f.file);
  for (const [parent, children] of blockedBy)
    diagnostics.push({ severity: "error", group: "Invalid files", file: parent, line: 1, col: 1, message: `${children.length} file(s) in this folder are not loaded until ${parent} is fixed.`, hint: children.slice(0, 4).join(", ") + (children.length > 4 ? ", …" : "") });
  const loaded = <R extends ParsedFile["role"]>(role: R) => files.filter((f): f is Extract<ParsedFile, { role: R }> => f.role === role && !orphaned.has(f.file));
  const lineKey = (service: Address, major: number) => `${service}@v${major}`;
  const openapi = new Map(loaded("openapi").map((f) => [lineKey(f.service, f.major), f]));
  // The contract lines of each service, oldest first.
  const serviceLines = new Map<Address, number[]>();
  for (const f of files)
    if ((f.role === "openapi" || f.role === "grpc" || f.role === "asyncapi") && !orphaned.has(f.file))
      serviceLines.set(f.service, [...new Set([...(serviceLines.get(f.service) ?? []), f.major])].sort((a, b) => a - b));
  const asyncapi = loaded("asyncapi");
  const signatureFiles = new Map(files.filter((f) => f.role === "signatures").map((f) => [f.file, f as Extract<ParsedFile, { role: "signatures" }>]));

  const src = (f: EntityFile, path: (string | number)[] = []) => {
    const [line, col] = positionOf(f.positions, path);
    return { file: f.file, line, col };
  };
  const report = (d: Omit<Diagnostic, "severity" | "group"> & Partial<Pick<Diagnostic, "severity" | "group">>) =>
    diagnostics.push({ severity: "error", group: "Consistency", ...d });

  // ---- Versions and explicit loading ----
  // A feature, resource, library or client is a folder of lines (v<n>/). Its parent file lists it with the
  // line its bare address loads: service.yaml features:/resources:/libraries:, platform.yaml resources:/
  // libraries:, registry.yaml clients:/libraries:. That line takes the bare address and status current;
  // the others keep `…@v<n>`. A folder its parent does not list is not loaded.
  const registryFile = files.find((f): f is Extract<ParsedFile, { role: "registry" }> => f.role === "registry");
  const versionAlias = new Map<Address, Address>(); // `x@v<n>` of the default line → x
  const unlisted = new Map<Address, { file: string; parent: string }>(); // any address of an unlisted entity → why
  const isLine = (f: EntityFile) => (VERSIONED_KINDS as string[]).includes(f.kind) && versionOf(f.address) !== null;
  const lineFiles = new Map<Address, EntityFile[]>(); // bare address → its lines, oldest first
  for (const f of docs.values()) {
    if (!isLine(f)) continue;
    const bare = withoutVersion(f.address);
    lineFiles.set(bare, [...(lineFiles.get(bare) ?? []), f].sort((a, b) => versionOf(a.address)! - versionOf(b.address)!));
  }
  /** The parent's map for an entity, with where to report problems in it. Null when the parent is not loaded. */
  const parentMap = (bare: Address) => {
    const at = listedIn(bare)!;
    if (at.parent === "registry") {
      const map = registryFile?.doc?.[at.key as "clients" | "libraries"] ?? {};
      const pos = (path: (string | number)[]) => { const [line, col] = positionOf(registryFile?.positions ?? {}, path); return { file: REGISTRY_FILE, line, col }; };
      return { ...at, map: map as Record<string, string>, pos, loaded: true };
    }
    const parent = docs.get(at.parent);
    const map = ((parent?.doc as Record<string, unknown> | undefined)?.[at.key] ?? {}) as Record<string, string>;
    return { ...at, map, pos: (path: (string | number)[]) => (parent ? src(parent, path) : { file: at.file, line: 1, col: 1 }), loaded: !!parent };
  };
  const statusOf = (f: EntityFile) => (f.doc as { status: Status }).status;
  /** Moves a doc, and for a library every function and signature under it, from one address to another. */
  const rekey = (from: Address, to: Address) => {
    for (const [a, d] of [...docs]) {
      if (a !== from && !a.startsWith(`${from}/`)) continue;
      const moved = to + a.slice(from.length);
      docs.delete(a);
      versionAlias.set(a, moved);
      // A default line is current; a feature's first line that is still a draft stays one, so it never looks served.
      const status = (d.doc as { status?: Status }).status === "draft" && d.kind === "feature" ? "draft" : "current";
      docs.set(moved, { ...d, address: moved, ...(a === from ? { doc: { ...d.doc, status } } : {}) });
    }
  };
  const dropUnder = (from: Address, why: { file: string; parent: string }) => {
    for (const a of [...docs.keys()]) if (a === from || a.startsWith(`${from}/`)) { docs.delete(a); unlisted.set(a, why); }
  };
  for (const [bare, list] of lineFiles) {
    const at = parentMap(bare);
    if (!at.loaded) continue; // the parent's own error is reported
    const names = list.map((f) => `v${versionOf(f.address)}`).join(", ");
    const entry = at.map[at.id];
    if (entry === undefined) {
      const suggest = [...list].reverse().find((f) => statusOf(f) !== "archived" && statusOf(f) !== "draft") ?? list[list.length - 1];
      report({ ...src(list[0]), group: "Versions", message: `${bare} is not loaded: ${at.file} does not list it under ${at.key}.`, hint: `List it there: ${at.key}: { ${at.id}: v${versionOf(suggest.address)} }. Its lines: ${names}.` });
      const why = { file: list[0].file, parent: at.file };
      unlisted.set(bare, why);
      for (const f of list) dropUnder(f.address, why);
      continue;
    }
    const major = Number(entry.slice(1));
    const pick = list.find((f) => versionOf(f.address) === major);
    if (!pick) {
      report({ ...at.pos([at.key, at.id]), group: "Versions", message: `${at.key}.${at.id} loads v${major}, but ${bare} has no v${major}/ (lines: ${names}).`, hint: `Name one of its lines, or create v${major}/ with npm run versions -- ${bare} --major.` });
      continue;
    }
    const st = statusOf(pick);
    // A feature designed before it is built has no served line yet, so its draft may be the one that loads.
    const planned = st === "draft" && pick.kind === "feature" && !list.some((f) => statusOf(f) === "live" || statusOf(f) === "deprecated");
    if (!planned && (st === "draft" || st === "archived"))
      report({ ...at.pos([at.key, at.id]), group: "Versions", message: `${at.key}.${at.id} loads v${major}, which is ${st}${st === "draft" ? " and not served yet" : " and no longer served"}.`, hint: `Load a live line, or set its status to live: npm run versions -- ${pick.address} --status live` });
    else if (st === "deprecated")
      report({ ...at.pos([at.key, at.id]), group: "Versions", severity: "warning", message: `${at.key}.${at.id} loads v${major}, which is deprecated, so every bare reference to ${bare} reaches a line that is going away.`, hint: list.some((f) => f !== pick && statusOf(f) === "live") ? `Load a live line: npm run versions -- ${withVersion(bare, versionOf(list.find((f) => f !== pick && statusOf(f) === "live")!.address)!)} --default` : "Make a live line to move to." });
    rekey(pick.address, bare);
  }
  // A map entry for something that has no folder at all.
  const parents: { address: Address | "registry"; doc: Record<string, unknown> | undefined }[] = [
    ...[...docs.values()].filter((f) => f.kind === "service" || f.kind === "platform").map((f) => ({ address: f.address, doc: f.doc as Record<string, unknown> })),
    { address: "registry", doc: registryFile?.doc as Record<string, unknown> | undefined },
  ];
  for (const { address, doc } of parents)
    for (const key of ["features", "resources", "libraries", "clients"] as const) {
      for (const id of Object.keys((doc?.[key] ?? {}) as Record<string, string>)) {
        const child = childAddress(address, key, id);
        if (!child || lineFiles.has(child)) continue;
        const at = parentMap(child);
        const line = Number(at.map[id].slice(1));
        report({ ...at.pos([key, id]), group: "Missing files", message: `${key}.${id} loads ${child}, which has no folder (expected ${expectedFile(withVersion(child, line))}).`, hint: `Create it: npm run new -- ${kindOf(child)} ${child}, or remove the line.` });
      }
    }
  /** A line's place in its life, as the model keeps it on every versioned entity. */
  const lifeOf = (f: EntityFile) => {
    const d = f.doc as { status: Status; sunset?: string };
    return { major: f.major ?? 0, status: d.status, ...(d.sunset ? { sunset: d.sunset } : {}), versions: [] as VersionRef[] };
  };
  /** The address an entity is stored under: the bare address for a default line. */
  const canonical = (a: Address) => versionAlias.get(a) ?? a;

  // ---- 1. Entities, without references resolved yet ----
  const of = <K extends string>(kind: K) => [...docs.values()].filter((f) => f.kind === kind).sort((a, b) => a.address.localeCompare(b.address));

  for (const f of of("platform")) {
    const d = f.doc as PlatformDoc;
    entities[f.address] = { address: f.address, kind: "platform", id: d.id, version: d.version, name: d.name, source: src(f), code: d.code, owner: d.owner, repo: d.repo, description: d.description, services: [], resources: [], libraries: [] } satisfies Platform;
  }
  for (const f of of("resource")) {
    const d = f.doc as ResourceDoc;
    entities[f.address] = { address: f.address, kind: "resource", id: d.id, version: d.version, name: d.name, source: src(f), ...lifeOf(f), platform: platformOf(f.address)!, service: serviceOf(f.address) ?? undefined, type: d.type, broker: d.broker, detail: d.detail, owner: d.owner, url: d.url, events: [] } satisfies Resource;
  }
  for (const f of of("service")) {
    const d = f.doc as ServiceDoc;
    entities[f.address] = {
      address: f.address, kind: "service", id: d.id, version: d.version, name: d.name, source: src(f), platform: platformOf(f.address)!, code: d.code, facing: d.facing, owner: d.owner,
      runtime: d.runtime, style: d.style, layers: d.style ? Object.keys(STYLES[d.style].layers).map((id) => ({ id })) : [], repo: d.repo, provides: d.provides, description: d.description, features: [], functions: [], events: [], resources: [], libraries: [], uses: [],
      contracts: files.filter((x) => (x.role === "openapi" || x.role === "grpc" || x.role === "asyncapi") && x.service === f.address).map((x) => x.file).sort(),
    } satisfies Service;
  }
  for (const f of of("library")) {
    const d = f.doc as LibraryDoc;
    const scope = scopeOf(f.address)!;
    entities[f.address] = { address: f.address, kind: "library", id: d.id, version: d.version, name: d.name, source: src(f), ...lifeOf(f), level: scope.level, scope: scope.owner, module: d.module, owner: d.owner, repo: d.repo, description: d.description, functions: [] } satisfies Library;
  }
  // An event declared in several contract lines: the newest line takes the bare address, older ones `@v<n>`.
  const newestEvent = new Map<Address, number>();
  const noteEvent = (service: Address, id: string, major: number) => {
    const [p, s] = service.split("/");
    const bare = addr.event(p, s, id);
    newestEvent.set(bare, Math.max(newestEvent.get(bare) ?? 0, major));
  };
  for (const f of asyncapi) for (const ch of Object.values(f.contract?.channels ?? {})) noteEvent(f.service, ch.id, f.major);
  for (const f of openapi.values()) for (const wh of Object.values(f.contract?.webhooks ?? {})) noteEvent(f.service, wh.name, f.major);
  const eventAddress = (service: Address, id: string, major: number) => {
    const [p, s] = service.split("/");
    const bare = addr.event(p, s, id);
    if (newestEvent.get(bare) !== major) return withVersion(bare, major);
    versionAlias.set(withVersion(bare, major), bare);
    return bare;
  };
  // Each AsyncAPI channel is an event, owned by the service whose folder holds the file.
  for (const f of asyncapi) {
    for (const ch of Object.values(f.contract?.channels ?? {})) {
      const address = eventAddress(f.service, ch.id, f.major);
      const broker = brokerOf(ch.protocol);
      if (ch.protocol && !broker) diagnostics.push({ severity: "warning", group: "Contracts", file: f.file, line: ch.line, col: 1, message: `Channel "${ch.id}" uses protocol "${ch.protocol}", which the registry does not know, so it shows no broker.`, hint: `Known: ${Object.values(BROKER_LABEL).join(", ")}.` });
      entities[address] = {
        address, kind: "event", id: ch.id, version: "contract", name: ch.title ?? ch.address, source: { file: f.file, line: ch.line }, service: f.service, description: ch.description,
        fields: ch.fields, channel: ch.address, broker, messages: ch.messages, sends: ch.sends, receives: ch.receives, delivery: ch.delivery,
        major: f.major, ...(ch.deprecated ? { deprecated: true } : {}),
      } satisfies EventEntity;
    }
  }
  // Outbound webhooks (OpenAPI 3.1 `webhooks:`) are events too, so a step publishes one the way it publishes a message.
  for (const f of openapi.values()) {
    for (const wh of Object.values(f.contract?.webhooks ?? {})) {
      if (!ID_PATTERN.test(wh.name)) {
        diagnostics.push({ severity: "error", group: "Contracts", file: f.file, line: wh.line, col: 1, message: `Webhook name "${wh.name}" must be kebab-case, because it becomes the event id (…/ev/${wh.name}).` });
        continue;
      }
      const address = eventAddress(f.service, wh.name, f.major);
      const clash = entities[address];
      if (clash) {
        diagnostics.push({ severity: "error", group: "Contracts", file: f.file, line: wh.line, col: 1, message: `Webhook "${wh.name}" has the same id as a channel in ${clash.source.file}.`, hint: "Rename one: both would be " + address + "." });
        continue;
      }
      entities[address] = {
        address, kind: "event", id: wh.name, version: "contract", name: wh.name, source: { file: f.file, line: wh.line }, service: f.service, description: wh.description,
        fields: wh.fields, channel: `${wh.method} to subscribers`, broker: "webhook", messages: [], sends: true, receives: false, delivery: [], major: f.major,
      } satisfies EventEntity;
    }
  }
  // Every .proto of a service is one contract; an rpc declared twice is reported.
  const grpc: Contracts["grpc"] = new Map();
  for (const f of loaded("grpc")) {
    if (!f.contract) continue;
    const key = lineKey(f.service, f.major);
    const into = grpc.get(key) ?? { files: [], contract: { rpcs: {} } as GrpcContract };
    for (const [name, rpc] of Object.entries(f.contract.rpcs)) {
      const before = into.contract.rpcs[name];
      if (before) diagnostics.push({ severity: "error", group: "Contracts", file: f.file, line: rpc.line, col: 1, message: `rpc "${name}" is also declared in ${before.file}.`, hint: "Each Service.Method may be declared once per contract line." });
      else into.contract.rpcs[name] = rpc;
    }
    grpc.set(key, { files: [...into.files, f.file], contract: into.contract });
  }
  const contracts: Contracts = { openapi, grpc };
  for (const f of of("function")) {
    const d = f.doc as FunctionDoc;
    const owner = libraryOf(f.address) ?? serviceOf(f.address)!;
    let signature = d.signature ? { input: d.signature.input.map(toField), output: d.signature.output.map(toField), throws: d.signature.throws ?? [] } : null;
    if (d.contract) {
      const [fileName, name] = d.contract.split("#");
      // Next to library.yaml (in the line's folder) or service.yaml.
      const ownerDir = libraryOf(f.address) ? f.file.split("/functions/")[0] : f.file.split("/").slice(0, 4).join("/");
      const contractFile = `${ownerDir}/${fileName}`;
      const sig = signatureFiles.get(contractFile)?.contract?.signatures[name ?? ""];
      if (sig) signature = { input: sig.input, output: sig.output, throws: sig.throws };
      else {
        const s = src(f, ["contract"]);
        report({ ...s, group: "Missing files", message: signatureFiles.has(contractFile) ? `Signature "${name}" is not in ${contractFile}.` : `Contract file ${contractFile} does not exist.`, hint: `contract is written as <file>#<name>, relative to ${ownerDir}/.` });
      }
    }
    if (libraryOf(f.address) && !d.visibility)
      report({ ...src(f), message: `${d.name} is in a library, so it must say who may call it.`, hint: "Add visibility: public (anyone who may use the library) or private (the library's own code)." });
    if (!libraryOf(f.address) && d.visibility)
      report({ ...src(f, ["visibility"]), message: `${d.name} is a service's function, which only that service may call, so it takes no visibility.`, hint: "Remove visibility:. To share the function, move it to a library." });
    entities[f.address] = {
      address: f.address, kind: "function", id: d.id, version: d.version, name: d.name, source: src(f), owner, type: d.type, visibility: d.visibility, essential: d.essential ?? false,
      module: d.module, description: d.description, signature: signature ?? { input: [], output: [], throws: [] }, usedBy: [],
      groups: [], steps: [], flow: [], dataflow: { needs: {}, unchecked: [] }, emits: [], fingerprint: functionFingerprint(d as Record<string, unknown>),
    } satisfies FunctionEntity;
  }

  /** The shortest reference that names one thing: res/x, ev/x, fn/x, or the full address. */
  const explicitRef = (a: Address, kind: EntityKind, v: number | null) => {
    const id = withoutVersion(a).split("/").pop()!;
    const short = kind === "resource" ? `res/${id}` : kind === "event" ? `ev/${id}` : kind === "function" && a.includes("/fn/") ? `fn/${id}` : withoutVersion(a);
    return v !== null ? withVersion(short, v) : short;
  };

  // ---- 2. Reference resolution, shared by every kind of reference ----
  const resolve = (ref: string, scope: RefScope, allowed: EntityKind[], at: { file: string; line: number; col: number }, what: string): { to: Address | null; targetKind?: EntityKind; missing?: Missing } => {
    const list = candidates(ref, scope);
    // A short reference that fits more than one thing would silently change meaning when a file is added
    // (review 3.1): name every match and ask for the full address. The first match is still used.
    if (!withoutVersion(ref).includes("/")) {
      const fits = [...new Set(list.map(canonical))].filter((c) => entities[c] && (allowed as string[]).includes(entities[c].kind));
      if (fits.length > 1)
        report({
          ...at, severity: "warning", group: "Consistency",
          message: `${what} "${ref}" could mean ${fits.map((c) => `${c} (${entities[c].kind})`).join(" or ")}. It is read as ${fits[0]}.`,
          hint: `Say which one: ${fits.map((c) => `"${explicitRef(c, entities[c].kind, versionOf(ref))}"`).join(" or ")}.`,
        });
    }
    for (const c of list.map(canonical)) {
      const hit = entities[c];
      if (hit && (allowed as string[]).includes(hit.kind)) return { to: c, targetKind: hit.kind };
      if (hit) {
        report({ ...at, message: `${what} "${ref}" points at a ${hit.kind}, which it cannot use.`, hint: `It may point at: ${allowed.join(", ")}.` });
        return { to: null, missing: { ref, reason: `points at a ${hit.kind}` } };
      }
    }
    const unlistedHit = list.find((c) => unlisted.has(c));
    if (unlistedHit) {
      const why = unlisted.get(unlistedHit)!;
      report({ ...at, group: "Missing files", message: `${what} "${ref}" points at ${withoutVersion(unlistedHit)}, which is not loaded because ${why.parent} does not list it.`, hint: `List it in ${why.parent} (see the error at ${why.file}).` });
      return { to: null, missing: { ref, reason: `not listed in ${why.parent}`, expectedFile: why.file } };
    }
    const blockedHit = list.find((c) => blockedEntities.has(c));
    if (blockedHit) {
      const file = blockedEntities.get(blockedHit)!;
      report({ ...at, group: "Missing files", message: `${what} "${ref}" points at ${blockedHit}, but ${file} is not loaded because its parent folder's entity file is missing or rejected.`, hint: "Fix the parent file reported above." });
      return { to: null, missing: { ref, reason: "parent not loaded", expectedFile: file } };
    }
    const rejectedHit = list.find((c) => rejected.has(c));
    if (rejectedHit) {
      const file = rejected.get(rejectedHit)!;
      report({ ...at, group: "Missing files", message: `${what} "${ref}" points at ${rejectedHit}, but ${file} was rejected, so it is not loaded.`, hint: `Fix the errors reported for ${file}.` });
      return { to: null, missing: { ref, reason: `${file} was rejected`, expectedFile: file } };
    }
    // For a missing target, suggest the shared place first: a short `roster-db` most likely means the platform's resource.
    const fits = list.filter((c) => (allowed as string[]).includes(kindOf(c) ?? ""));
    const expectedAddr = fits.find((c) => scopeOf(c)?.level !== "service") ?? fits[0] ?? list[0];
    const expected = expectedFile(expectedAddr) ?? undefined;
    const create = createCommand(expectedAddr) ?? undefined;
    const pool = Object.values(entities).filter((e) => (allowed as string[]).includes(e.kind)).map((e) => e.address);
    const guess = closest(expectedAddr, pool) ?? closest(ref, pool.map((p) => p.split("/").pop()!).filter(Boolean));
    const didYouMean = guess ? pool.find((p) => p === guess || p.endsWith(`/${guess}`)) : undefined;
    report({
      ...at, group: "Missing files",
      message: `${what} "${ref}"${ref === expectedAddr ? "" : ` → ${expectedAddr}`} not found${expected ? ` (expected ${expected})` : ""}.`,
      hint: [didYouMean ? `Did you mean "${didYouMean}"?` : "", create ? `Create it: ${create}` : ""].filter(Boolean).join(" ") || undefined,
    });
    return { to: null, missing: { ref, reason: "not found", expectedFile: expected, createCommand: create, didYouMean } };
  };

  // Resources: owner platform, external refs, queue events.
  for (const f of of("resource")) {
    const r = entities[f.address] as Resource;
    const d = f.doc as ResourceDoc;
    // Parents list the line they load; other lines are reached by @v<n> and the Versions list.
    if (r.address === withoutVersion(r.address)) {
      if (r.service) (entities[r.service] as Service | undefined)?.resources.push(r.address);
      else (entities[r.platform] as Platform | undefined)?.resources.push(r.address);
    }
    if (d.ref) r.ref = resolve(d.ref, { platform: r.platform }, TARGETS.resourceRef, src(f, ["ref"]), "ref").to;
    d.events?.forEach((e, i) => {
      const at = src(f, ["events", i]);
      const res = resolve(e, { platform: r.platform }, TARGETS.queueEvent, at, "Event");
      if (!res.to) return;
      r.events.push(res.to);
      const ev = entities[res.to] as EventEntity;
      if (r.broker && ev.broker && r.broker !== ev.broker && !(r.type === "queue" && subscribesTo(r.broker, ev.broker)))
        report({ ...at, severity: "warning", message: `${r.name} runs on ${BROKER_LABEL[r.broker]}, but channel "${ev.id}" is bound to ${BROKER_LABEL[ev.broker]} in ${ev.source.file}.`, hint: "Make the resource's broker and the channel's binding agree." });
    });
  }
  for (const s of Object.values(entities).filter((e): e is Service => e.kind === "service")) (entities[s.platform] as Platform).services.push(s.address);
  for (const fn of Object.values(entities).filter((e): e is FunctionEntity => e.kind === "function")) {
    const owner = entities[fn.owner];
    if (owner?.kind === "service") owner.functions.push(fn.address);
    if (owner?.kind === "library") owner.functions.push(fn.address);
  }
  for (const l of Object.values(entities).filter((e): e is Library => e.kind === "library")) {
    const holder = l.scope ? entities[l.scope] : undefined;
    if ((holder?.kind === "platform" || holder?.kind === "service") && l.address === withoutVersion(l.address)) holder.libraries.push(l.address);
  }
  for (const ev of Object.values(entities).filter((e): e is EventEntity => e.kind === "event")) (entities[ev.service] as Service | undefined)?.events.push(ev.address);

  /**
   * The Outcome box: rows the contract gives, with the feature's own `outcome:` on top. Each declared
   * value is checked: the ack step exists, the dead letter is a queue or topic, the idempotency key is in the payload.
   */
  const linkOutcome = (o: OutcomeDoc | undefined, feature: Feature, f: EntityFile, scope: RefScope): [string, string][] | null => {
    const entry = feature.entry;
    const at = (...path: (string | number)[]) => src(f, ["outcome", ...path]);
    if (o && entry.reply === "response")
      report({ ...at(), severity: "warning", message: `This ${entry.badge} entry replies with a response, so the caller already learns the outcome.`, hint: "outcome is for one-way entries: message, webhook, schedule, or an endpoint with no response body." });
    if (!o && entry.reply === "response") return null;
    const rows = new Map<string, string>(entry.outcome);
    if (o?.ack) {
      const step = /^after (.+)$/.exec(o.ack)?.[1];
      // A step or a whole group: after a group means once its last step is done.
      const ids = [...feature.steps.map((s) => s.id), ...feature.groups.map((g) => g.id)];
      if (step && !ids.includes(step)) {
        const guess = closest(step, ids);
        report({ ...at("ack"), message: `ack waits for step or group "${step}", which is not in this feature.`, hint: guess ? `Did you mean "after ${guess}"?` : `Steps and groups: ${ids.join(", ")}.` });
      }
      const label = step ? feature.steps.find((s) => s.id === step) : undefined;
      const group = step ? feature.groups.find((g) => g.id === step) : undefined;
      rows.set("Ack", o.ack === "on-receive" ? "as soon as it arrives" : o.ack === "on-success" ? "when every step succeeds" : `after ${label ? numbered(label) : group ? `the ${group.title} group` : step}`);
    }
    if (o?.retry) rows.set("Retry", o.retry.attempts === 0 ? "never" : `${o.retry.attempts} ×${o.retry.backoff ? `, ${o.retry.backoff} apart` : ""}`);
    if (o?.["dead-letter"]) {
      const r = resolve(o["dead-letter"], scope, ["resource"], at("dead-letter"), "dead-letter");
      if (r.to) checkScope(r.to, feature.service, at("dead-letter"), report);
      const res = r.to ? (entities[r.to] as Resource) : null;
      if (res && res.type !== "queue" && res.type !== "topic") report({ ...at("dead-letter"), message: `dead-letter points at ${res.name}, a ${res.type}; it must be a queue or a topic.` });
      rows.set("Dead letter", res ? `${res.name}${res.broker ? ` · ${BROKER_LABEL[res.broker]}` : ""}` : o["dead-letter"]);
    }
    if (o?.idempotency) {
      const names = entry.input.map((x) => x.name);
      if (entry.input.length && !names.includes(o.idempotency)) {
        const guess = closest(o.idempotency, names);
        report({ ...at("idempotency"), message: `idempotency key "${o.idempotency}" is not a field of the ${entry.inputTitle.toLowerCase()}.`, hint: guess ? `Did you mean "${guess}"?` : `Fields: ${names.join(", ") || "none"}.` });
      }
      rows.set("Idempotency", `by ${o.idempotency}`);
    }
    if (o?.overlap) {
      if (entry.protocol !== "schedule") report({ ...at("overlap"), severity: "warning", message: "overlap only applies to a schedule entry." });
      rows.set("If still running", { skip: "skip this run", queue: "run after it", allow: "run alongside" }[o.overlap]);
    }
    return [...rows].sort(([a], [b]) => OUTCOME_ORDER.indexOf(a) - OUTCOME_ORDER.indexOf(b));
  };

  /** A feature's `entry:`, read from its file: it may not be linked yet. */
  const entryOf = (a: Address) => (docs.get(a)?.doc as FeatureDoc | undefined)?.entry;
  /**
   * Between services only endpoints are called. A function belongs to its service, so another one can't call it or a
   * feature that has nothing else; and `facing` says how far the service's endpoints are open. Events are not calls.
   */
  const checkReach = (to: Address | null, caller: Address, at: At) => {
    const target = to ? entities[to] : undefined;
    if (!to || !target) return;
    const kind = target.kind;
    if (kind === "function" && !libraryOf(to) && target.owner !== caller)
      return report({ ...at, message: `${to} is a function of ${target.owner}, so ${caller} can't call it.`, hint: `Call an endpoint of ${target.owner}, or move the function to a library both may use.` });
    if (kind !== "service" && kind !== "feature") return;
    const owner = kind === "feature" ? target.service : to;
    if (owner === caller) return;
    const entry = kind === "feature" ? entryOf(to) : undefined;
    if (entry?.fn && protocolOf(entry) === "fn")
      return report({ ...at, message: `${to} has no endpoint, only the function ${entry.fn.name}, so ${caller} can't reach it.`, hint: `Give the feature an endpoint, or move what both need to a library.` });
    const service = entities[owner] as Service | undefined;
    if (service?.facing === "internal" && platformOf(owner) !== platformOf(caller))
      report({ ...at, message: `${owner} is internal to platform ${platformOf(owner)}, so ${caller} can't call it.`, hint: `Set facing: platforms in ${service.source.file} if other platforms may call it, or go through a service that is open to them.` });
  };

  /**
   * Step numbers follow who runs what, not where a step sits in the file. Steps on the main path (alone, or
   * in a group no step calls) count 1, 2, 3… in file order. A called group's steps go under the step that
   * calls it, 3.1, 3.2, whether the call waits or not, and deeper calls nest on (3.2.1). A group called by
   * more than one step has no one place: it is numbered under its first caller and warned about.
   */
  const numberSteps = (steps: Step[], at: (id: string, ...more: (string | number)[]) => { file: string; line: number; col: number }, what: string) => {
    const callers = new Map<string, { step: Step; call: number }[]>();
    for (const st of steps) st.calls.forEach((c, j) => c.group && callers.set(c.group, [...(callers.get(c.group) ?? []), { step: st, call: j }]));
    for (const [g, list] of callers)
      for (const extra of list.slice(1))
        report({ ...at(extra.step.id, "calls", extra.call, "to"), severity: "warning", group: "Consistency", message: `Group "${g}" is called by more than one step (${list.map((x) => `"${x.step.id}"`).join(", ")}), so its steps have no single place in the ${what}.`, hint: "Call it from one step, or export it as a function of the service and call that from each step." });
    let main = 0;
    for (const st of steps) if (!st.group || !callers.has(st.group)) st.number = String(++main);
    const done = new Set(steps.filter((st) => !st.group || !callers.has(st.group)).map((st) => st.id));
    const byId = new Map(steps.map((st) => [st.id, st]));
    const numberOf = (st: Step, seen: Set<string>): string => {
      if (done.has(st.id) || seen.has(st.id)) return st.number;
      seen.add(st.id);
      const caller = callers.get(st.group!)![0].step;
      const inGroup = steps.filter((x) => x.group === st.group);
      st.number = `${numberOf(byId.get(caller.id)!, seen)}.${inGroup.indexOf(st) + 1}`;
      done.add(st.id);
      return st.number;
    };
    for (const st of steps) numberOf(st, new Set());
  };

  /**
   * A process: steps in order, alone or in groups, with their calls, links and payloads. The body of a
   * feature or of a service function; `what` names the holder in messages.
   */
  /** Direct calls that list the inputs they pass, checked once every feature has its entry. */
  const passed: { to: Address; names: string[]; step: string; at: (i: number) => { file: string; line: number; col: number } }[] = [];
  const linkProcess = (f: EntityFile, processes: NonNullable<FunctionDoc["processes"]>, service: Address, scope: RefScope, what = "feature") => {
    // `processes` lists steps, alone or in named groups. Flatten them, remembering where each one is in the file.
    const paths = new Map<string, (string | number)[]>();
    const nodeAt = (id: string, ...more: (string | number)[]) => src(f, [...(paths.get(id) ?? ["processes"]), ...more]);
    const payload = (v: string | string[] | undefined): Payload => (Array.isArray(v) ? { names: v } : v ? { text: v } : {});
    /** A node's `next:` as links: a jump list as written, or one link per arm of a branch, in order. */
    const linksOf = (n: { id?: string; group?: string; next?: StepDoc["next"] }, path: (string | number)[]): FlowNode["next"] => {
      const nx = n.next;
      if (nx === "end" || !nx) return nx;
      const name = n.id ?? n.group;
      if (Array.isArray(nx)) {
        nx.forEach((l, k) => {
          if (l.when) report({ ...src(f, [...path, "next", k, "when"]), message: `"${name}" writes a condition on a link; a branch is now written with next: when.`, hint: `Write next: { when: [- ${l.when} -> ${l.to}, - else -> <step>] }. The else arm says where it goes when the condition doesn't hold.` });
        });
        if (nx.length > 1 && nx.every((l) => !l.when))
          report({ ...src(f, [...path, "next"]), severity: "warning", group: "Consistency", message: `"${name}" jumps to ${nx.length} steps at once (${nx.map((l) => l.to).join(", ")}).`, hint: "For a choice between them, write a branch: next: { when: [- <condition> -> <step>, - else -> <step>] }. To run steps side by side, put them in a parallel group and call it." });
        return nx.map((l, k) => ({ to: l.to, when: l.when, pass: l.pass, line: src(f, [...path, "next", k]).line }));
      }
      const arms = nx.when.map((a, k) => ({ arm: parseArm(a), k }));
      const elses = arms.filter((x) => x.arm?.otherwise);
      if (elses.length > 1) report({ ...src(f, [...path, "next", "when", elses[1].k]), message: `"${name}" has ${elses.length} else arms.`, hint: "A branch has at most one else, as its last arm." });
      else if (elses.length && elses[0].k !== arms.length - 1) report({ ...src(f, [...path, "next", "when", elses[0].k]), message: `The else arm of "${name}" is not the last, so the arms after it are never tried.`, hint: "Move - else -> … to the end of when:." });
      arms.forEach(({ arm, k }) => {
        if (arm?.sep === "then") report({ ...src(f, [...path, "next", "when", k]), severity: "warning", group: "Consistency", message: `An arm of "${name}" is written with then; files use -> so they read the same.`, hint: "Run npm run tidy, which rewrites then to -> and changes nothing else." });
      });
      return arms.flatMap(({ arm, k }) => (arm ? [{ to: arm.to, ...(arm.when ? { when: arm.when } : { otherwise: true as const }), pass: arm.pass, line: src(f, [...path, "next", "when", k]).line }] : []));
    };
    const patternOf = (d: StepDoc["pattern"], path: (string | number)[], host: Parameters<typeof readPattern>[1]) => {
      if (!d) return {};
      const { pattern, problems } = readPattern(d, host);
      for (const p of problems) report({ ...src(f, [...path, "pattern", ...p.path]), message: p.message, hint: p.hint });
      return { pattern };
    };
    const items: string[] = [];
    const groupIds = new Set<string>();
    const groups: Group[] = [];
    const groupSteps = new Map<string, StepDoc[]>();
    const listed = processes.flatMap((entry, i): { st: StepDoc; group?: string; path: (string | number)[] }[] => {
      if (!("steps" in entry)) {
        items.push(entry.id);
        return [{ st: entry, group: undefined, path: ["processes", i] }];
      }
      const gid = entry.id ?? slug(entry.group);
      if (groupIds.has(gid)) report({ ...src(f, ["processes", i, entry.id ? "id" : "group"]), message: `Group "${entry.group}" (id ${gid}) is used twice in this ${what}.`, hint: "A group is drawn as one box: move its steps under one entry, or give it another id." });
      groupIds.add(gid);
      items.push(gid);
      paths.set(gid, ["processes", i]);
      const path = ["processes", i];
      groupSteps.set(gid, entry.steps);
      groups.push({
        id: gid, title: entry.group, description: entry.description, in: payload(entry.in), out: entry.out ? { names: Object.keys(entry.out) } : {}, sources: entry.out ?? {}, final: entry.final ?? false, parallel: entry.parallel || undefined,
        next: linksOf(entry, path), line: src(f, path).line,
        steps: entry.steps.map((st) => st.id),
        ...patternOf(entry.pattern, path, { id: gid, steps: entry.steps.map((st) => st.id) }),
      });
      if (entry.parallel) {
        // Side by side: no order inside, so no links inside, and something to wait for.
        if (entry.steps.length < 2) report({ ...src(f, [...path, "parallel"]), severity: "warning", group: "Consistency", message: `Group "${gid}" is parallel but has one step, so nothing runs side by side.`, hint: "Remove parallel:, or add the steps that run next to it." });
        entry.steps.forEach((st, k) => {
          if (st.next !== undefined) report({ ...src(f, [...path, "steps", k, "next"]), message: `Step "${st.id}" is in parallel group "${gid}", whose steps run side by side, but it says next:.`, hint: "Steps of a parallel group have no order. Write links on the step that calls the group, or take the step out of the group." });
        });
        if (entry.steps.every((st) => st.calls?.length && st.calls.every((c) => c.async)))
          report({ ...src(f, [...path, "parallel"]), severity: "warning", group: "Consistency", message: `Group "${gid}" is parallel, but every call in it says async: true, so nothing in it is waited for.`, hint: "Drop parallel: and the calls' async:, and call the group with async: true instead." });
      }
      return entry.steps.map((st, k) => ({ st, group: gid, path: ["processes", i, "steps", k] }));
    });
    const stepIds = new Set<string>();
    const steps = listed.map(({ st, group, path }, i): Step => {
      if (stepIds.has(st.id)) report({ ...src(f, [...path, "id"]), message: `Step id "${st.id}" is used twice in this ${what}.`, hint: "Step ids must be unique: links like #process:" + st.id + " depend on it." });
      stepIds.add(st.id);
      paths.set(st.id, path);
      const callIds = new Set<string>();
      const calls = (st.calls ?? []).map((c, j): Call => {
        const at = src(f, [...path, "calls", j, "to"]);
        const sends = Array.isArray(c.sends) ? c.sends.join(", ") : c.sends;
        const id = c.id ?? c.to.split("/").pop()!;
        if (callIds.has(id)) report({ ...src(f, [...path, "calls", j]), message: `Call id "${id}" is used twice in step "${st.id}".`, hint: "Give one of them an explicit `id`." });
        callIds.add(id);
        const notInputs = (what: string) => {
          if (Array.isArray(c.sends)) report({ ...src(f, [...path, "calls", j, "sends"]), message: `Step "${st.id}" lists what it sends to ${what}, but a list names the inputs of a feature that is run directly.`, hint: `Write it as text: sends: "${sends}".` });
        };
        // A group of this process is called like a function: it runs, then the step goes on.
        if (groupIds.has(c.to)) {
          notInputs(`group "${c.to}"`);
          // Sync waits for the group's out; async starts it and goes on, so nothing comes back.
          if (c.async && c.gets) report({ ...src(f, [...path, "calls", j, "gets"]), message: `Step "${st.id}" starts group "${c.to}" with async: true, so nothing comes back, but the call says gets: "${c.gets}".`, hint: "Remove gets:, or drop async: true to wait for the group's out." });
          if (c.effect) report({ ...src(f, [...path, "calls", j, "effect"]), severity: "warning", group: "Consistency", message: `Step "${st.id}" calls group "${c.to}" with effect: ${c.effect}, which a call to a group doesn't use.`, hint: "Remove effect:. To start the group without waiting for it, write async: true." });
          return { id, ref: c.to, to: null, group: c.to, sends, gets: c.gets, async: c.async || undefined, line: at.line };
        }
        const r = resolve(c.to, scope, TARGETS.call, at, `Step "${st.id}" calls`);
        if (r.to) checkScope(r.to, service, at, report);
        if (r.to && r.targetKind === "function") checkVisibility(entities[r.to] as FunctionEntity, at, report);
        // Whether a call changes something in another service or outside system can't be told from the target,
        // so it is written, and the feature's Side effects can list it (review 3.2). An archived line is a record.
        const target = r.to ? entities[r.to] : undefined;
        const live = (f.doc as { status?: string }).status !== "archived";
        if (live) checkReach(r.to, service, at);
        // Inside one service a feature is run like a function: never through its endpoint.
        const inProcess = !!r.to && r.targetKind === "feature" && serviceOf(r.to) === service;
        if (inProcess && Array.isArray(c.sends) && live) passed.push({ to: r.to!, names: c.sends, step: st.id, at: (i) => src(f, [...path, "calls", j, "sends", i]) });
        else if (r.to && !inProcess) notInputs(target && "name" in target ? target.name : r.to);
        if (inProcess && c.effect && live)
          report({ ...src(f, [...path, "calls", j, "effect"]), severity: "warning", group: "Consistency", message: `Step "${st.id}" calls feature "${c.to}" of its own service with effect: ${c.effect}, which an in-process call doesn't use.`, hint: "Remove effect:. The feature's own steps say what changes, and Side effects follows them." });
        if (r.to === service && live)
          report({ ...at, severity: "warning", group: "Consistency", message: `Step "${st.id}" calls its own service, ${service}, as if over the network.`, hint: "Name the function (fn/<id>) or the feature it runs: inside a service, calls are in-process." });
        if (target && !c.effect && !inProcess && r.to !== service && needsEffect(target) && live) {
          const guess = looksLike({ sends } as Call);
          report({
            ...at, severity: "warning", group: "Consistency",
            message: `Step "${st.id}" calls ${"name" in target ? target.name : r.to} without saying what it does there, so Side effects can't tell whether it changes anything.`,
            hint: `Add effect: create, update or delete if it changes something there (listed in Side effects), or effect: read if it only looks.${sends ? ` "${sends}" looks like ${guess}.` : ""}`,
          });
        }
        const store = target?.kind === "resource" && (target.type === "database" || target.type === "cache");
        if (store && !c.effect && sends && live && !effectOfStatement(sends))
          report({
            ...at, severity: "warning", group: "Consistency",
            message: `Step "${st.id}" sends "${sends}" to ${target.name}, which doesn't say whether it changes anything there, so Side effects leaves it out.`,
            hint: "Add effect: create, update or delete if it changes something, or effect: read if it only looks. Or start sends: with the statement or method, such as INSERT, PutItem or insertOne.",
          });
        return { id, ref: c.to, to: r.to, targetKind: r.targetKind, sends, gets: c.gets, effect: inProcess ? undefined : c.effect, async: c.async || undefined, ...(inProcess ? { inProcess } : {}), missing: r.missing, line: at.line };
      });
      const on = st.next && !Array.isArray(st.next) && st.next !== "end" ? st.next.on : undefined;
      if (on && !callIds.has(on)) {
        const guess = closest(on, [...callIds]);
        report({ ...src(f, [...path, "next", "on"]), message: `Step "${st.id}" branches on "${on}", which is not one of its calls.`, hint: guess ? `Did you mean "${guess}"?` : callIds.size ? `Its calls are: ${[...callIds].join(", ")}. A call's id defaults to the last part of its to:, or set id:.` : "on: names a call of this step whose answer the arms match. Add the call, or remove on:." });
      }
      return {
        id: st.id, number: String(i + 1), position: i + 1, kind: st.kind, label: st.label, group, does: st.does, in: payload(st.in), out: payload(st.out),
        next: linksOf(st, path), ...(on ? { on } : {}), line: src(f, path).line,
        rules: st.rules ?? [], map: (st.map ?? []).map((m) => [m.from, m.to]), calls,
        ...patternOf(st.pattern, path, { id: st.id, calls: [...callIds] }),
      };
    });
    numberSteps(steps, nodeAt, what);
    const flow = flowOf(items, groups, steps);
    // Variants are ways to do one job, but steps of a group run one after the other. So a branch picks one of them,
    // or the group is parallel, which says that each does its own share. Otherwise the diagram would show a sequence.
    for (const g of groups) {
      if (g.parallel) continue;
      const role = g.pattern?.roles.find((r) => r.is === "step");
      if (!role) continue;
      const spot = src(f, [...paths.get(g.id)!, "pattern", "roles", role.role]);
      const name = PATTERNS[g.pattern!.use].name;
      const hint = "Make them one step, with the pattern on it and the variants as its parts. Or branch to one of them, and let each jump to the step after the group. Or, when every one runs for its own share, write parallel: true.";
      const then = (from: string) => {
        const seen = new Set<string>();
        const todo = [from];
        while (todo.length) {
          const id = todo.pop()!;
          for (const l of flow) if (l.from === id && l.call === undefined && !seen.has(l.to)) {
            seen.add(l.to);
            todo.push(l.to);
          }
        }
        return seen;
      };
      for (const a of role.names) {
        const b = role.names.find((x) => x !== a && then(a).has(x));
        if (!b) continue;
        report({ ...spot, message: `${name} at "${g.id}" has variants that run one after the other: "${b}" comes after "${a}".`, hint });
        break;
      }
    }
    // A call always comes back, so a group that replies to the client can't be called: the reply would end the request.
    for (const st of steps)
      st.calls.forEach((c, j) => {
        const reply = c.group ? (groupSteps.get(c.group) ?? []).find((x) => x.kind === "response") : undefined;
        if (reply) report({ ...src(f, [...paths.get(st.id)!, "calls", j, "to"]), message: `Step "${st.id}" calls group "${c.group}", whose step "${reply.id}" replies to the client. A call comes back, but a reply ends the request.`, hint: `To end the request there, link to "${reply.id}" instead: next: { when: [- <condition> -> ${reply.id}, - else -> <step>] }, and take it out of the group.` });
      });
    // A branch with no else falls through to the item after it: say where, so the drawing, the brief and the hint can.
    const calledGroups = new Set(flow.filter((l) => l.call !== undefined).map((l) => l.to));
    const chain = items.filter((id) => !calledGroups.has(id));
    for (const st of steps) {
      if (!Array.isArray(st.next) || !st.next.some((l) => l.when || l.otherwise)) continue;
      // Where file order goes after this step: the next step of its group, else the item after the group (or the step).
      const g = st.group ? groups.find((x) => x.id === st.group) : undefined;
      const k = g ? g.steps.indexOf(st.id) : -1;
      const after = chain[chain.indexOf(g?.id ?? st.id) + 1];
      st.inOrder = g && !g.parallel && k < g.steps.length - 1 ? g.steps[k + 1] : g && calledGroups.has(g.id) ? "return" : (after ?? "end");
      if (!st.next.every((l) => !!l.when)) continue;
      // else is optional: with none, the flow goes on to the next item. The details box and the brief name it.
      st.fallthrough = st.inOrder;
    }
    /** The flow checks, run once every function's process is linked. */
    const live = (f.doc as { status?: string }).status !== "archived";
    const check = (entry: string[]) => checkFlow({ items, groups, steps, at: nodeAt, report, entry, live }, flow);
    return { groups, steps, flow, groupSteps, check };
  };

  /** What a call to a function ends up publishing: through its own steps, and the functions and own features they call. */
  const published = new Map<Address, Set<Address>>();
  function fnPublishes(fn: Address, seen = new Set<Address>()): Set<Address> {
    if (published.has(fn)) return published.get(fn)!;
    const out = new Set<Address>();
    const e = entities[fn] as FunctionEntity | Feature;
    if (seen.has(fn) || !e?.steps) return out;
    seen.add(fn);
    const consumed = e.kind === "feature" ? consumedBy(e.entry, entities) : new Set<Address>();
    for (const st of e.steps)
      for (const c of st.calls) {
        const t = c.to ? entities[c.to] : undefined;
        if (!t) continue;
        if (t.kind === "function" || c.inProcess) fnPublishes(t.address, seen).forEach((p) => out.add(p));
        else if ((c.effect ?? guessEffect(c, st, t, consumed)) === "publish") out.add(t.address);
      }
    if (!seen.size || [...seen][0] === fn) published.set(fn, out);
    return out;
  }
  /** A group against the service function with its id: same steps, in and out, or what differs. */
  const swapOf = (g: Group, raw: StepDoc[], fn: FunctionEntity): NonNullable<Group["swap"]> => {
    const fnDoc = docs.get(fn.address)?.doc as FunctionDoc | undefined;
    const differs: string[] = [];
    if (stableStringify(withoutExits(raw)) !== stableStringify(fnDoc?.processes ?? [])) differs.push("steps differ");
    if (stableStringify(g.in.names ?? []) !== stableStringify(fn.signature.input.map((x) => x.type))) differs.push("in differs from its input");
    if (stableStringify(g.out.names ?? []) !== stableStringify(fn.signature.output.map((x) => x.type))) differs.push("out differs from its output");
    return { fn: fn.address, same: !differs.length, differs };
  };

  // Every feature is known before any call is resolved, so a call to a feature that is linked later is found.
  for (const f of of("feature"))
    entities[f.address] = { address: f.address, kind: "feature", platform: platformOf(f.address)!, service: serviceOf(f.address)! } as Feature;

  // Service functions with a process: linked like a feature's, then checked once all are linked.
  const fnChecks: (() => void)[] = [];
  for (const f of of("function")) {
    const d = f.doc as FunctionDoc;
    const fn = entities[f.address] as FunctionEntity;
    if (d.final) {
      fn.final = { since: d.final.since, fingerprint: d.final.fingerprint, changed: d.final.fingerprint !== fn.fingerprint };
      if (fn.final.changed)
        report({ ...src(f, ["final"]), severity: "warning", message: `fn ${fn.id} was marked final on ${d.final.since} and has changed since.`, hint: `Bump its version and run npm run freeze -- ${fn.address} to accept the change, or undo it.` });
    }
    if (!d.processes) continue;
    if (libraryOf(f.address)) {
      report({ ...src(f, ["processes"]), message: "Only service functions can have a process for now.", hint: "Move the function into a service's functions/ folder, or keep it signature-only." });
      continue;
    }
    const service = fn.owner;
    const scope = { platform: platformOf(service)!, service: service.split("/")[1] };
    const proc = linkProcess(f, d.processes, service, scope, "function");
    Object.assign(fn, { groups: proc.groups, steps: proc.steps, flow: proc.flow });
    fnChecks.push(() => {
      // It starts from its parameters: by name, or by type (a group's in names types: ValidRequest).
      fn.dataflow = proc.check([...fn.signature.input.flatMap((x) => [x.name, x.type])]);
      const made = new Set(fn.steps.flatMap((st) => st.out.names ?? []));
      const free = fn.steps.some((st) => st.out.text);
      fn.signature.output.forEach((o, k) => {
        if (!free && !made.has(o.type) && !made.has(o.name))
          report({ ...src(f, ["signature", "output", k]), severity: "warning", message: `fn ${fn.id} returns ${o.name}: ${o.type}, but none of its steps puts out ${o.type}.`, hint: `Its steps put out: ${[...made].join(", ") || "nothing"}.` });
      });
    });
    for (const st of fn.steps) for (const c of st.calls) if (c.to && c.targetKind === "function") (entities[c.to] as FunctionEntity).usedBy.push({ from: fn.address, step: st.id });
  }
  fnChecks.forEach((run) => run());

  // Features: entry point, steps and calls.
  const usedEntries = new Set<string>();
  const lineUsers = new Map<string, Status[]>(); // contract line → the status of each feature version in it
  for (const f of of("feature")) {
    const d = f.doc as FeatureDoc;
    const service = serviceOf(f.address)!;
    const platform = platformOf(f.address)!;
    const scope = { platform: platform, service: service.split("/")[1] };
    const feature: Feature = {
      address: f.address, kind: "feature", id: d.id, version: d.version, name: d.name, source: src(f), platform, service, summary: d.summary,
      major: f.major ?? 1, status: d.status, ...(d.sunset ? { sunset: d.sunset } : {}), versions: [],
      entry: undefined!, outcome: null, emits: [], input: [], output: [], errors: [], groups: [], steps: [], flow: [], dataflow: { needs: {}, unchecked: [] },
    };
    // The contract line: named with contract:, or the service's only line.
    const have = serviceLines.get(service) ?? [];
    const named = d.contract ? Number(d.contract.slice(1)) : null;
    if (named !== null && have.length && !have.includes(named)) {
      const guess = closest(d.contract!, have.map((n) => `v${n}`));
      report({ ...src(f, ["contract"]), message: `contract: ${d.contract} names a line ${service} does not have (contracts/${d.contract}/).`, hint: guess ? `Did you mean "${guess}"? Lines: ${have.map((n) => `v${n}`).join(", ")}.` : `Create it with npm run versions -- ${service} --contract.` });
    }
    const protocol = protocolOf(d.entry);
    const inProcess = protocol === "fn";
    if (inProcess && d.contract && d.status !== "archived")
      report({ ...src(f, ["contract"]), severity: "warning", group: "Consistency", message: `${d.name} has no endpoint, so it is in no contract line, but it says contract: ${d.contract}.`, hint: "Remove contract:. What goes in and out is written under entry: fn:." });
    if (named === null && have.length > 1 && !inProcess)
      report({ ...src(f), message: `${service} has contract lines ${have.map((n) => `v${n}`).join(", ")}, so this feature must say which its entry is in.`, hint: `Add contract: v${have[have.length - 1]} next to entry:.` });
    const line = `v${named ?? have[have.length - 1] ?? 1}`;
    const contract = `${service}@${line}`;
    const at = src(f, ["entry", protocol]);
    const entry = ENTRY_KINDS[protocol].resolve(d.entry[protocol] as never, {
      feature: f.address, service, file: f.file, at, entities, contracts, report, contract, contractDir: `${f.file.split("/").slice(0, 4).join("/")}/contracts/${line}`,
      resolve: (ref, allowed, what) => resolve(ref, scope, allowed, at, what),
    });
    if (d.entry.fn) entry.fn = entryFn(d.entry.fn);
    if (!entry.missing && !inProcess) usedEntries.add(entry.event ? `${service}#${entry.event}` : `${contract}#${entry.ref}`);
    if (have.length && !inProcess) {
      entry.line = line;
      lineUsers.set(contract, [...(lineUsers.get(contract) ?? []), d.status]);
    }
    Object.assign(feature, { entry, input: entry.input, output: entry.output, errors: entry.errors });
    const proc = linkProcess(f, d.processes, service, scope);
    Object.assign(feature, { groups: proc.groups, steps: proc.steps, flow: proc.flow });
    feature.dataflow = proc.check([entry.protocol === "message" ? "message" : "request", ...entry.input.flatMap((x) => (inProcess ? [x.name, x.type] : [x.name]))]);
    // A group with a function of the same id: could it be replaced by a call to it?
    for (const g of feature.groups) {
      const fnAddr = `${service}/fn/${g.id}`;
      const fn = entities[fnAddr];
      if (fn?.kind !== "function") continue;
      g.swap = swapOf(g, proc.groupSteps.get(g.id) ?? [], fn as FunctionEntity);
      // Exported and not yet swapped: the group still runs, so it is held to the same promise as its frozen function.
      // A line on its way out is not: it keeps saying what it served while the function goes on with the newer lines.
      if (d.status !== "deprecated" && d.status !== "archived" && g.final && (fn as FunctionEntity).final && !g.swap.same)
        report({
          severity: "warning", file: f.file, line: g.line, col: 1,
          message: `Group "${g.title}" is final and was exported to fn/${g.id}, but no longer matches it: ${g.swap.differs.join(", ")}.`,
          hint: `Undo the change, make the same change to ${expectedFile(fnAddr)} (then npm run freeze -- ${fnAddr}), or swap the group for a call to fn/${g.id}.`,
        });
    }
    feature.outcome = linkOutcome(d.outcome, feature, f, scope);
    entities[f.address] = feature;
    // An archived version is a record: it stays out of the service's diagrams.
    if (d.status !== "archived") (entities[service] as Service | undefined)?.features.push(f.address);
    for (const st of feature.steps) for (const c of st.calls) if (c.to && c.targetKind === "function") (entities[c.to] as FunctionEntity).usedBy.push({ from: f.address, step: st.id });
  }

  // Nothing may lead back to itself in-process: through functions, or features of the same service.
  {
    const state = new Map<Address, "open" | "done">();
    const stack: Address[] = [];
    const visit = (a: Address) => {
      state.set(a, "open");
      stack.push(a);
      const e = entities[a] as FunctionEntity | Feature;
      for (const st of e.steps)
        for (const c of st.calls) {
          if (!c.to || !(c.inProcess || entities[c.to]?.kind === "function")) continue;
          if (state.get(c.to) === "open") {
            const loop = [...stack.slice(stack.indexOf(c.to)), c.to].map((x) => entities[x] as FunctionEntity | Feature);
            const mixed = loop.some((x) => x.kind === "feature");
            const at = docs.get(a)!;
            report({ ...src(at, [...pathOfStep(at.doc as FunctionDoc, st.id), "calls", st.calls.indexOf(c), "to"]), message: `${mixed ? "Features and functions" : "Functions"} call each other in a loop: ${loop.map((x) => x.id).join(" → ")}.`, hint: `A ${mixed ? "feature or function" : "function"} may not lead back to itself. Move the shared part into a function both call.` });
          } else if (!state.has(c.to)) visit(c.to);
        }
      stack.pop();
      state.set(a, "done");
    };
    const holders = Object.values(entities).filter((e) => e.kind === "function" || e.kind === "feature");
    for (const e of holders) if (!state.has(e.address)) visit(e.address);
  }
  // Worked out once every step is linked, since a call may run a function or feature of any file.
  for (const e of Object.values(entities)) {
    if (e.kind === "feature") e.emits = emitsOf(e.steps, e.entry, entities);
    if (e.kind === "function" && e.steps.length) e.emits = [...fnPublishes(e.address)];
  }

  // Service uses: declared ones, plus whatever its features and functions call.
  for (const f of of("service")) {
    const s = entities[f.address] as Service;
    const scope = { platform: s.platform, service: s.id };
    const seen = new Set<string>();
    (f.doc as ServiceDoc).uses?.forEach((u, i) => {
      const r = resolve(u.to, scope, TARGETS.use, src(f, ["uses", i, "to"]), "uses");
      if (r.to) checkScope(r.to, s.address, src(f, ["uses", i, "to"]), report);
      checkReach(r.to, s.address, src(f, ["uses", i, "to"]));
      s.uses.push({ ref: u.to, to: r.to, how: u.how, origin: "declared", missing: r.missing });
      if (r.to) seen.add(r.to);
    });
    const holders = [...s.features, ...s.functions].map((a) => entities[a] as Feature | FunctionEntity);
    // A feature or function that calls a resource or another service the service does not declare: the service page
    // and the home page then show a dependency nobody wrote down, with no `how`. Warn once per target.
    const undeclared = new Set<Address>();
    for (const holder of holders) {
      for (const st of holder.steps) for (const c of st.calls) {
        const dep = c.to ? dependencyOf(c.to, entities) : null;
        if (!dep || dep === s.address || seen.has(dep) || seen.has(c.to!) || undeclared.has(dep)) continue;
        undeclared.add(dep);
        report({
          severity: "warning", file: holder.source.file, line: c.line, col: 1,
          message: `Step "${st.id}" calls ${c.to}, but ${s.address} does not list ${dep} under uses.`,
          hint: `Add it to ${s.source.file}: uses: - { to: ${dep}, how: <what for> }`,
        });
      }
    }
    for (const holder of holders) {
      for (const st of holder.steps) for (const c of st.calls) {
        if (!c.to || (c.inProcess && serviceOf(c.to) === s.address) || seen.has(c.to) || c.to === s.address) continue;
        seen.add(c.to);
        s.uses.push({ ref: c.ref, to: c.to, origin: "feature" });
      }
    }
  }

  for (const f of of("client")) {
    const d = f.doc as ClientDoc;
    const uses: Use[] = d.uses.map((u, i) => {
      const at = src(f, ["uses", i, "to"]);
      const r = resolve(u.to, {}, TARGETS.clientUse, at, "Client uses");
      if (r.to && (entities[r.to] as Service).facing !== "client") report({ ...at, message: `Client uses ${r.to}, which is ${(entities[r.to] as Service).facing === "platforms" ? "open to other platforms, not to client apps" : "internal"}.`, hint: "Clients may only use client-facing services; set facing: client on the service or remove the use." });
      return { ref: u.to, to: r.to, how: u.how, origin: "declared", missing: r.missing };
    });
    entities[f.address] = { address: f.address, kind: "client", id: d.id, version: d.version, name: d.name, source: src(f), ...lifeOf(f), detail: d.detail, uses } satisfies Client;
  }

  // ---- Versions: every line of an entity, and what each line promises ----
  checkVersions(entities, lineUsers, contracts, report);

  // ---- 3. Whole-model checks ----
  const modelCtx: ModelContext = { entities, contracts, report };
  const callers = new Map<Address, Set<string>>();
  for (const e of Object.values(entities))
    if (e.kind === "feature" || e.kind === "function")
      for (const st of e.steps) for (const c of st.calls) if (c.to && c.inProcess) callers.set(c.to, (callers.get(c.to) ?? new Set()).add(e.name));
  for (const p of passed) {
    const { name, entry } = entities[p.to] as Feature;
    if (entry.missing) continue; // reported where the entry is written
    const inputs = entry.input.map((x) => x.name);
    p.names.forEach((n, i) => {
      if (inputs.includes(n)) return;
      const guess = closest(n, inputs);
      report({ ...p.at(i), message: `Step "${p.step}" sends "${n}" to ${name}, which ${inputs.length ? "has no such input" : "takes no input"}.`, hint: guess ? `Did you mean "${guess}"?` : inputs.length ? `Its inputs are: ${inputs.join(", ")}.` : "Remove sends:." });
    });
  }
  for (const fa of Object.values(entities).filter((e): e is Feature => e.kind === "feature")) {
    fa.entry.fn?.rows.push(["Called by", [...(callers.get(fa.address) ?? [])].join(", ") || "nothing yet"]);
    const complete = ENTRY_KINDS[fa.entry.protocol].complete;
    if (complete) fa.entry = complete(fa.entry, fa.address, modelCtx);
  }
  for (const kind of Object.values(ENTRY_KINDS)) kind.unused?.(usedEntries, modelCtx);
  for (const p of Object.values(entities).filter((e): e is Platform => e.kind === "platform"))
    if (!p.services.length) report({ file: p.source.file, line: p.source.line, col: 1, message: `Platform "${p.id}" has no services.`, hint: `Add one: npm run new -- service ${p.id}/<service-id>` });
  for (const l of Object.values(entities).filter((e): e is Library => e.kind === "library"))
    if (!l.functions.length) report({ severity: "warning", file: l.source.file, line: l.source.line, col: 1, message: `Library "${l.id}" has no functions in ${l.source.file.replace(/\/library\.ya?ml$/, "")}/functions/.` });
  for (const fn of Object.values(entities).filter((e): e is FunctionEntity => e.kind === "function"))
    if (fn.visibility !== "public" && fn.essential)
      report({ severity: "warning", file: fn.source.file, line: fn.source.line, col: 1, message: `${fn.name} can't be essential: nobody outside ${entities[fn.owner]?.name ?? fn.owner} may call it.`, hint: `${libraryOf(fn.address) ? "Make it public" : "Move it to a library"} so others can use it, or drop essential.` });
  // A library or resource declared in a service or platform with the same id as one a level up hides that one for short references.
  for (const e of Object.values(entities).filter((x) => x.kind === "library" || x.kind === "resource")) {
    const sc = scopeOf(e.address)!;
    const up = [
      ...(sc.level === "service" && e.kind === "library" ? [addr.platformLibrary(platformOf(e.address)!, e.id), addr.library(e.id)] : []),
      ...(sc.level === "service" && e.kind === "resource" ? [addr.resource(platformOf(e.address)!, e.id)] : []),
      ...(sc.level === "platform" && e.kind === "library" ? [addr.library(e.id)] : []),
    ].find((a) => entities[a]);
    if (up) report({ severity: "warning", file: e.source.file, line: e.source.line, col: 1, message: `${e.kind === "library" ? "Library" : "Resource"} "${e.id}" shadows ${up}: inside ${sc.owner}, short references now mean this one.`, hint: "Rename one of them, or write the full address where you mean the other." });
  }
  for (const cycle of serviceCycles(entities)) report({ severity: "warning", file: (entities[cycle[0]] as Service).source.file, line: 1, col: 1, message: `Services depend on each other in a cycle: ${cycle.join(" → ")}.` });

  diagnostics.sort((a, b) => (a.severity === b.severity ? a.file.localeCompare(b.file) || a.line - b.line : a.severity === "error" ? -1 : 1));
  // Only the lines that parents load; other lines stay in `entities` under `…@v<n>`.
  const list = (k: Entity["kind"]) => Object.values(entities).filter((e) => e.kind === k && e.address === withoutVersion(e.address)).map((e) => e.address).sort();
  return { entities, platforms: list("platform"), libraries: list("library"), clients: list("client"), diagnostics, stale: false };
}

const toField = (f: { name: string; type: string; description?: string }): Field => ({ name: f.name, type: f.type, rule: f.description });

type At = { file: string; line: number; col: number };
type Report = (d: Omit<Diagnostic, "severity" | "group">) => void;

/**
 * A library or library function may only be used from inside the platform or service whose folder declares it.
 * Resources: platform ones stay shared (other platforms read their topics), service ones are private to the service.
 */
function checkScope(target: Address, callerService: Address, at: At, report: Report) {
  const sc = scopeOf(target);
  if (!sc || sc.level === "global" || (sc.level === "platform" && kindOf(target) === "resource")) return;
  if (sc.level === "platform" && platformOf(callerService) !== sc.owner)
    report({ ...at, message: `${target} belongs to platform ${sc.owner} and can't be used from ${callerService}.`, hint: `Move it up to the top-level libraries/ folder, or use it from inside ${sc.owner}.` });
  if (sc.level === "service" && callerService !== sc.owner)
    report({ ...at, message: `${target} belongs to service ${sc.owner} and can't be used from ${callerService}.`, hint: `Move it up to platforms/${platformOf(sc.owner!)}/${kindOf(target) === "resource" ? "resources" : "libraries"}/, or use it from inside ${sc.owner}.` });
}

function checkVisibility(fn: FunctionEntity, at: At, report: Report) {
  if (fn.visibility === "private" && libraryOf(fn.address))
    report({ ...at, message: `${fn.address} is private to its library and can't be called from a step.`, hint: "Make it public, or call a public function of the library instead." });
}

/** Simple cycles between services through their uses. */
function serviceCycles(entities: Record<Address, Entity>): Address[][] {
  const services = Object.values(entities).filter((e): e is Service => e.kind === "service");
  const next = (a: Address) => (entities[a] as Service).uses.flatMap((u) => {
    // Through one of its features or functions counts too; an event does not: nobody waits for it.
    const t = u.to && ["service", "feature", "function"].includes(entities[u.to]?.kind) ? dependencyOf(u.to, entities) : null;
    return t && t !== a ? [t] : [];
  });
  const cycles: Address[][] = [];
  const seen = new Set<string>();
  const visit = (a: Address, path: Address[]) => {
    for (const n of next(a)) {
      const i = path.indexOf(n);
      if (i >= 0) {
        const cyc = [...path.slice(i), n];
        const key = [...cyc].slice(0, -1).sort().join(",");
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push(cyc);
        }
      } else if (path.length < 12) visit(n, [...path, n]);
    }
  };
  services.forEach((s) => visit(s.address, [s.address]));
  return cycles;
}

function createCommandForFile(file: string): string | undefined {
  const p = file.split("/");
  if (p[0] === "platforms" && p.length === 3) return createCommand(addr.platform(p[1])) ?? undefined;
  if (p[0] === "platforms" && p[2] === "services" && p[4] === "libraries") return createCommand(addr.serviceLibrary(p[1], p[3], p[5])) ?? undefined;
  if (p[0] === "platforms" && p[2] === "services") return createCommand(addr.service(p[1], p[3])) ?? undefined;
  if (p[0] === "libraries") return createCommand(addr.library(p[1])) ?? undefined;
  if (p[0] === "platforms" && p[2] === "libraries") return createCommand(addr.platformLibrary(p[1], p[3])) ?? undefined;
  return undefined;
}

/** Where a step is in a process list: alone, or inside a group. */
function pathOfStep(doc: { processes?: FunctionDoc["processes"] }, id: string): (string | number)[] {
  for (const [i, entry] of (doc.processes ?? []).entries()) {
    if (!("steps" in entry)) {
      if (entry.id === id) return ["processes", i];
    } else {
      const k = entry.steps.findIndex((st) => st.id === id);
      if (k >= 0) return ["processes", i, "steps", k];
    }
  }
  return ["processes"];
}

/**
 * A group's steps without their links out of the group: those say where the feature goes after the
 * group, which is the caller's business, not part of what a function made from the group does.
 */
export function withoutExits(steps: StepDoc[]): StepDoc[] {
  const ids = new Set(steps.map((st) => st.id));
  return steps.map((st) => {
    if (!Array.isArray(st.next)) return st;
    const inside = st.next.filter((l) => ids.has(l.to));
    const { next: _next, ...rest } = st; // eslint-disable-line @typescript-eslint/no-unused-vars
    return inside.length ? { ...rest, next: inside } : rest;
  });
}

/**
 * What a call to `to` makes its service depend on, for the uses check: a resource itself, or the service
 * behind a service, feature or event. Functions and libraries are code, not runtime dependencies: null.
 */
export function dependencyOf(to: Address, entities: Readonly<Record<Address, Entity>>): Address | null {
  const t = entities[to];
  if (!t) return null;
  if (t.kind === "resource" || t.kind === "service") return to;
  if (t.kind === "feature" || t.kind === "event") return serviceOf(to);
  if (t.kind === "function" && !libraryOf(to)) return t.owner;
  return null;
}

/** "2026-12-19": today, as `sunset:` dates are written. */
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Lines of the same feature: each gets the list of all of them; two that are still served may not
 * share an entry; a version's status agrees with its contract's `deprecated`; a sunset is kept; and
 * nothing calls a version that is going away. A contract line that only archived versions use is noted.
 */
function checkVersions(entities: Record<Address, Entity>, lineUsers: Map<string, Status[]>, contracts: Contracts, report: (d: Omit<Diagnostic, "severity" | "group"> & Partial<Pick<Diagnostic, "severity" | "group">>) => void) {
  const group = "Versions" as const;
  const features = Object.values(entities).filter((e): e is Feature => e.kind === "feature");
  type Versioned = Feature | Resource | Library | Client;
  const versioned = Object.values(entities).filter((e): e is Versioned => (VERSIONED_KINDS as string[]).includes(e.kind));
  const all = new Map<Address, Versioned[]>();
  for (const e of versioned) all.set(withoutVersion(e.address), [...(all.get(withoutVersion(e.address)) ?? []), e]);
  for (const list of all.values()) {
    list.sort((a, b) => a.major - b.major);
    const versions: VersionRef[] = list.map((e) => ({ address: e.address, major: e.major, version: e.version, status: e.status, ...(e.sunset ? { sunset: e.sunset } : {}) }));
    for (const e of list) e.versions = versions;
  }
  const lines = new Map<Address, Feature[]>();
  for (const f of features) lines.set(withoutVersion(f.address), [...(lines.get(withoutVersion(f.address)) ?? []), f]);
  for (const list of lines.values()) {
    list.sort((a, b) => a.major - b.major);
    // Two served versions on one entry would draw two behaviours for the same endpoint, rpc or channel.
    const served = new Map<string, Feature>();
    for (const f of list) {
      // A draft is not served yet (a fresh --major copy shares its entry until changed); archived no longer is.
      if (f.status === "archived" || f.status === "draft" || f.entry.missing || f.entry.inProcess) continue;
      const key = f.entry.event ?? `${f.entry.line ?? ""}#${f.entry.protocol}#${f.entry.ref}`;
      const before = served.get(key);
      if (before) report({ group, file: f.source.file, line: f.source.line, col: 1, message: `v${f.major} and v${before.major} of ${f.name} are both served and both start from ${f.entry.label}${f.entry.line ? ` in contract line ${f.entry.line}` : ""}: one operation has one handler.`, hint: `If only the process changed and callers see nothing new, the contract stays as it is: edit v${before.major} in place with a minor bump, or keep v${f.major} as status: draft and, when it ships, run npm run versions -- ${withoutVersion(f.address)}@v${f.major} --replace (makes it the default and archives v${before.major}). Only a change callers see needs its own operation in a new contract line.` });
      else served.set(key, f);
    }
  }
  const now = today();
  for (const f of features) {
    const at = { file: f.source.file, line: f.source.line, col: 1 };
    if (f.entry.deprecated !== undefined && !f.entry.missing) {
      if (f.status === "deprecated" && !f.entry.deprecated)
        report({ ...at, group, severity: "warning", message: `${f.name} v${f.major} is deprecated, but its contract does not mark ${f.entry.label} deprecated, so API consumers are not told.`, hint: "Add deprecated: true to the operation or messages (option deprecated = true on an rpc)." });
      if (f.entry.deprecated && f.status !== "deprecated" && f.status !== "archived")
        report({ ...at, group, severity: "warning", message: `The contract marks ${f.entry.label} deprecated, but ${f.name} v${f.major} is ${f.status}.`, hint: `Set status: deprecated, or remove deprecated from the contract.` });
    }
  }
  for (const e of versioned) {
    const at = { file: e.source.file, line: e.source.line, col: 1 };
    if (e.sunset && e.status !== "deprecated")
      report({ ...at, group, severity: "warning", message: `${e.name} v${e.major} has sunset: ${e.sunset}, but only a deprecated version has a sunset.`, hint: "Set status: deprecated, or remove sunset." });
    else if (e.sunset && e.sunset < now)
      report({ ...at, group, severity: "warning", message: `${e.name} v${e.major} passed its sunset on ${e.sunset} and is still deprecated.`, hint: `Archive it once nothing uses it: npm run versions -- ${e.address} --status archived` });
  }
  // A call or use that reaches a line going away: a feature or resource line, or a function in a library line.
  const goingAway = (a: Address | null | undefined) => {
    const t = a ? entities[a] : undefined;
    const line = t?.kind === "function" && libraryOf(t.address) ? entities[libraryOf(t.address)!] : t;
    return line && (VERSIONED_KINDS as string[]).includes(line.kind) && ((line as Versioned).status === "deprecated" || (line as Versioned).status === "archived") ? (line as Versioned) : null;
  };
  const warnGoing = (to: Versioned, file: string, line: number, what: string) => {
    const current = to.versions.find((v) => v.status === "current");
    report({
      group, file, line, col: 1, severity: to.status === "archived" ? "error" : "warning",
      message: `${what} ${to.name} v${to.major}, which is ${to.status}${to.sunset ? ` (sunset ${to.sunset})` : ""}.`,
      hint: current ? `Use the current line instead: ${withoutVersion(to.address)} (v${current.major}).` : "It has no current line to move to.",
    });
  };
  const callers = [...features, ...Object.values(entities).filter((e): e is FunctionEntity => e.kind === "function")];
  for (const from of callers)
    for (const st of from.steps)
      for (const c of st.calls) {
        const to = goingAway(c.to);
        if (to) warnGoing(to, from.source.file, c.line, `Step "${st.id}" calls`);
      }
  for (const s of Object.values(entities).filter((e): e is Service => e.kind === "service"))
    for (const u of s.uses) {
      if (u.origin === "feature") continue; // reported at the call
      const to = goingAway(u.to);
      if (to) warnGoing(to, s.source.file, s.source.line, `${s.name} uses`);
    }
  // A contract line whose only users are archived versions is a record too.
  for (const [key, statuses] of lineUsers) {
    if (!statuses.length || statuses.some((x) => x !== "archived")) continue;
    const file = contracts.openapi.get(key)?.file ?? contracts.grpc.get(key)?.files[0];
    if (file) report({ group, severity: "warning", file, line: 1, col: 1, message: `Contract line ${key.split("@")[1]} of ${key.split("@")[0]} is used only by archived versions.`, hint: "Delete the line's folder once nothing is served from it." });
  }
}

/** The address a parent's map entry names: `features.register` in service s/x is s/x/register. */
function childAddress(parent: Address | "registry", key: "features" | "resources" | "libraries" | "clients", id: string): Address | null {
  if (parent === "registry") return key === "clients" ? addr.client(id) : key === "libraries" ? addr.library(id) : null;
  const [p, sv] = parent.split("/");
  if (sv === undefined) return key === "resources" ? addr.resource(p, id) : key === "libraries" ? addr.platformLibrary(p, id) : null;
  return key === "features" ? addr.feature(p, sv, id) : key === "resources" ? addr.serviceResource(p, sv, id) : key === "libraries" ? addr.serviceLibrary(p, sv, id) : null;
}

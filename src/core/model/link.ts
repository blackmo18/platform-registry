import { addr, candidates, createCommand, expectedFile, kindOf, platformOf, serviceOf, type Address, type EntityKind, type RefScope } from "../address";
import { closest } from "../text";
import { requiredParents } from "./files";
import type { ParsedFile } from "./parse";
import { positionOf } from "./positions";
import type { ClientDoc, FeatureDoc, FunctionDoc, LibraryDoc, PlatformDoc, ResourceDoc, ServiceDoc } from "./schemas";
import type { Call, Client, Diagnostic, Entity, EventEntity, Feature, Field, FunctionEntity, Library, Missing, Model, Platform, Resource, Service, Step, Use } from "./types";

type EntityFile = Extract<ParsedFile, { role: "entity" }>;

/** Which kinds each kind of reference may point at. */
const TARGETS = {
  call: ["resource", "service", "function", "feature", "event"],
  use: ["resource", "service", "function", "feature", "event"],
  clientUse: ["service"],
  trigger: ["event"],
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
  const openapi = new Map(files.filter((f) => f.role === "openapi" && !orphaned.has(f.file)).map((f) => [(f as Extract<ParsedFile, { role: "openapi" }>).service, f as Extract<ParsedFile, { role: "openapi" }>]));
  const signatureFiles = new Map(files.filter((f) => f.role === "signatures").map((f) => [f.file, f as Extract<ParsedFile, { role: "signatures" }>]));

  const src = (f: EntityFile, path: (string | number)[] = []) => {
    const [line, col] = positionOf(f.positions, path);
    return { file: f.file, line, col };
  };
  const report = (d: Omit<Diagnostic, "severity" | "group"> & Partial<Pick<Diagnostic, "severity" | "group">>) =>
    diagnostics.push({ severity: "error", group: "Consistency", ...d });

  // ---- 1. Entities, without references resolved yet ----
  const of = <K extends string>(kind: K) => [...docs.values()].filter((f) => f.kind === kind).sort((a, b) => a.address.localeCompare(b.address));

  for (const f of of("platform")) {
    const d = f.doc as PlatformDoc;
    entities[f.address] = { address: f.address, kind: "platform", id: d.id, version: d.version, name: d.name, source: src(f), code: d.code, owner: d.owner, repo: d.repo, description: d.description, services: [], resources: [] } satisfies Platform;
  }
  for (const f of of("resource")) {
    const d = f.doc as ResourceDoc;
    entities[f.address] = { address: f.address, kind: "resource", id: d.id, version: d.version, name: d.name, source: src(f), platform: platformOf(f.address)!, type: d.type, detail: d.detail, owner: d.owner, url: d.url, events: [] } satisfies Resource;
  }
  for (const f of of("service")) {
    const d = f.doc as ServiceDoc;
    entities[f.address] = {
      address: f.address, kind: "service", id: d.id, version: d.version, name: d.name, source: src(f), platform: platformOf(f.address)!, code: d.code, facing: d.facing, owner: d.owner,
      runtime: d.runtime, repo: d.repo, provides: d.provides, description: d.description, features: [], functions: [], events: [], uses: [], contractFile: openapi.get(f.address)?.file,
    } satisfies Service;
  }
  for (const f of of("library")) {
    const d = f.doc as LibraryDoc;
    entities[f.address] = { address: f.address, kind: "library", id: d.id, version: d.version, name: d.name, source: src(f), module: d.module, owner: d.owner, description: d.description, functions: [] } satisfies Library;
  }
  for (const f of files) {
    if (f.role !== "event" || orphaned.has(f.file) || !f.contract) continue;
    const id = f.address.split("/").pop()!;
    entities[f.address] = { address: f.address, kind: "event", id, version: "contract", name: f.contract.title || id, source: { file: f.file, line: 1 }, service: f.service, description: f.contract.description, fields: f.contract.fields } satisfies EventEntity;
  }
  for (const f of of("function")) {
    const d = f.doc as FunctionDoc;
    const owner = f.address.startsWith("lib/") ? addr.library(f.address.split("/")[1]) : serviceOf(f.address)!;
    let signature = d.signature ? { input: d.signature.input.map(toField), output: d.signature.output.map(toField), throws: d.signature.throws ?? [] } : null;
    if (d.contract) {
      const [fileName, name] = d.contract.split("#");
      const ownerDir = f.file.split("/").slice(0, f.address.startsWith("lib/") ? 2 : 4).join("/");
      const contractFile = `${ownerDir}/${fileName}`;
      const sig = signatureFiles.get(contractFile)?.contract?.signatures[name ?? ""];
      if (sig) signature = { input: sig.input, output: sig.output, throws: sig.throws };
      else {
        const s = src(f, ["contract"]);
        report({ ...s, group: "Missing files", message: signatureFiles.has(contractFile) ? `Signature "${name}" is not in ${contractFile}.` : `Contract file ${contractFile} does not exist.`, hint: `contract is written as <file>#<name>, relative to ${ownerDir}/.` });
      }
    }
    entities[f.address] = {
      address: f.address, kind: "function", id: d.id, version: d.version, name: d.name, source: src(f), owner, type: d.type, visibility: d.visibility, essential: d.essential ?? false,
      module: d.module, description: d.description, signature: signature ?? { input: [], output: [], throws: [] }, usedBy: [],
    } satisfies FunctionEntity;
  }

  // ---- 2. Reference resolution, shared by every kind of reference ----
  const resolve = (ref: string, scope: RefScope, allowed: EntityKind[], at: { file: string; line: number; col: number }, what: string): { to: Address | null; targetKind?: EntityKind; missing?: Missing } => {
    const list = candidates(ref, scope);
    for (const c of list) {
      const hit = entities[c];
      if (hit && (allowed as string[]).includes(hit.kind)) return { to: c, targetKind: hit.kind };
      if (hit) {
        report({ ...at, message: `${what} "${ref}" points at a ${hit.kind}, which it cannot use.`, hint: `It may point at: ${allowed.join(", ")}.` });
        return { to: null, missing: { ref, reason: `points at a ${hit.kind}` } };
      }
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
    const expectedAddr = list.find((c) => (allowed as string[]).includes(kindOf(c) ?? "")) ?? list[0];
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
    (entities[r.platform] as Platform | undefined)?.resources.push(r.address);
    if (d.ref) r.ref = resolve(d.ref, { platform: r.platform }, TARGETS.resourceRef, src(f, ["ref"]), "ref").to;
    d.events?.forEach((e, i) => {
      const res = resolve(e, { platform: r.platform }, TARGETS.queueEvent, src(f, ["events", i]), "Event");
      if (res.to) r.events.push(res.to);
    });
  }
  for (const s of Object.values(entities).filter((e): e is Service => e.kind === "service")) (entities[s.platform] as Platform).services.push(s.address);
  for (const fn of Object.values(entities).filter((e): e is FunctionEntity => e.kind === "function")) {
    const owner = entities[fn.owner];
    if (owner?.kind === "service") owner.functions.push(fn.address);
    if (owner?.kind === "library") owner.functions.push(fn.address);
  }
  for (const ev of Object.values(entities).filter((e): e is EventEntity => e.kind === "event")) (entities[ev.service] as Service | undefined)?.events.push(ev.address);

  // Features: contract operation, trigger, steps and calls.
  const usedOperations = new Set<string>();
  for (const f of of("feature")) {
    const d = f.doc as FeatureDoc;
    const service = serviceOf(f.address)!;
    const platform = platformOf(f.address)!;
    const scope = { platform: platform, service: service.split("/")[1] };
    const feature: Feature = {
      address: f.address, kind: "feature", id: d.id, version: d.version, name: d.name, source: src(f), platform, service, summary: d.summary,
      apiRef: d.api, operation: null, input: [], output: [], errors: [], steps: [],
    };
    if (d.api) {
      const contract = openapi.get(service);
      const op = contract?.contract?.operations[d.api];
      const at = src(f, ["api"]);
      if (!contract) {
        const expected = `${f.file.split("/").slice(0, 4).join("/")}/api.openapi.yaml`;
        report({ ...at, group: "Missing files", message: `api "${d.api}" needs the service contract, but ${expected} does not exist.`, hint: "Create the OpenAPI 3.1 file with an operation whose operationId is " + d.api + "." });
      } else if (contract.contract && !op) {
        const ops = Object.keys(contract.contract.operations);
        const guess = closest(d.api, ops);
        report({ ...at, group: "Missing files", message: `operationId "${d.api}" is not in ${contract.file}.`, hint: guess ? `Did you mean "${guess}"?` : `Available: ${ops.join(", ") || "none"}.` });
      }
      if (op) {
        usedOperations.add(`${service}#${d.api}`);
        Object.assign(feature, { operation: op, input: op.input, output: op.output, errors: op.errors });
      }
    }
    if (d.trigger) {
      const r = resolve(d.trigger.event, scope, TARGETS.trigger, src(f, ["trigger", "event"]), "Trigger event");
      feature.trigger = { ref: d.trigger.event, event: r.to, missing: r.missing };
      const ev = r.to ? (entities[r.to] as EventEntity) : null;
      if (ev) feature.input = ev.fields;
    }
    const stepIds = new Set<string>();
    feature.steps = d.steps.map((st, i): Step => {
      if (stepIds.has(st.id)) report({ ...src(f, ["steps", i, "id"]), message: `Step id "${st.id}" is used twice in this feature.`, hint: "Step ids must be unique: links like #process:" + st.id + " depend on it." });
      stepIds.add(st.id);
      const callIds = new Set<string>();
      const calls = (st.calls ?? []).map((c, j): Call => {
        const at = src(f, ["steps", i, "calls", j, "to"]);
        const r = resolve(c.to, scope, TARGETS.call, at, `Step "${st.id}" calls`);
        const id = c.id ?? c.to.split("/").pop()!;
        if (callIds.has(id)) report({ ...src(f, ["steps", i, "calls", j]), message: `Call id "${id}" is used twice in step "${st.id}".`, hint: "Give one of them an explicit `id`." });
        callIds.add(id);
        if (r.to && r.targetKind === "function") checkVisibility(entities[r.to] as FunctionEntity, service, at, report);
        return { id, ref: c.to, to: r.to, targetKind: r.targetKind, sends: c.sends, gets: c.gets, missing: r.missing, line: at.line };
      });
      return { id: st.id, number: i + 1, kind: st.kind, label: st.label, does: st.does, in: st.in, out: st.out, rules: st.rules ?? [], map: (st.map ?? []).map((m) => [m.from, m.to]), calls };
    });
    entities[f.address] = feature;
    (entities[service] as Service | undefined)?.features.push(f.address);
    for (const st of feature.steps) for (const c of st.calls) if (c.to && c.targetKind === "function") (entities[c.to] as FunctionEntity).usedBy.push({ feature: f.address, step: st.id });
  }

  // Service uses: declared ones, plus whatever its features call.
  for (const f of of("service")) {
    const s = entities[f.address] as Service;
    const scope = { platform: s.platform, service: s.id };
    const seen = new Set<string>();
    (f.doc as ServiceDoc).uses?.forEach((u, i) => {
      const r = resolve(u.to, scope, TARGETS.use, src(f, ["uses", i, "to"]), "uses");
      s.uses.push({ ref: u.to, to: r.to, how: u.how, origin: "declared", missing: r.missing });
      if (r.to) seen.add(r.to);
    });
    for (const fa of s.features) {
      for (const st of (entities[fa] as Feature).steps) for (const c of st.calls) {
        if (!c.to || seen.has(c.to) || c.to === s.address) continue;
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
      if (r.to && (entities[r.to] as Service).facing !== "client") report({ ...at, message: `Client uses ${r.to}, which is internal.`, hint: "Clients may only use client-facing services; set facing: client on the service or remove the use." });
      return { ref: u.to, to: r.to, how: u.how, origin: "declared", missing: r.missing };
    });
    entities[f.address] = { address: f.address, kind: "client", id: d.id, version: d.version, name: d.name, source: src(f), detail: d.detail, uses } satisfies Client;
  }

  // ---- 3. Whole-model checks ----
  for (const p of Object.values(entities).filter((e): e is Platform => e.kind === "platform"))
    if (!p.services.length) report({ file: p.source.file, line: p.source.line, col: 1, message: `Platform "${p.id}" has no services.`, hint: `Add one: npm run new -- service ${p.id}/<service-id>` });
  for (const l of Object.values(entities).filter((e): e is Library => e.kind === "library"))
    if (!l.functions.length) report({ severity: "warning", file: l.source.file, line: l.source.line, col: 1, message: `Library "${l.id}" has no functions in libraries/${l.id}/functions/.` });
  for (const [service, f] of openapi)
    for (const op of Object.values(f.contract?.operations ?? {}))
      if (!usedOperations.has(`${service}#${op.operationId}`)) report({ severity: "warning", group: "Contracts", file: op.source.file, line: op.source.line, col: 1, message: `Operation "${op.operationId}" is not used by any feature of ${service}.` });
  for (const cycle of serviceCycles(entities)) report({ severity: "warning", file: (entities[cycle[0]] as Service).source.file, line: 1, col: 1, message: `Services depend on each other in a cycle: ${cycle.join(" → ")}.` });

  diagnostics.sort((a, b) => (a.severity === b.severity ? a.file.localeCompare(b.file) || a.line - b.line : a.severity === "error" ? -1 : 1));
  const list = (k: Entity["kind"]) => Object.values(entities).filter((e) => e.kind === k).map((e) => e.address).sort();
  return { entities, platforms: list("platform"), libraries: list("library"), clients: list("client"), diagnostics, stale: false };
}

const toField = (f: { name: string; type: string; description?: string }): Field => ({ name: f.name, type: f.type, rule: f.description });

function checkVisibility(fn: FunctionEntity, callerService: Address, at: { file: string; line: number; col: number }, report: (d: Omit<Diagnostic, "severity" | "group">) => void) {
  if (fn.visibility === "private" && fn.owner !== callerService)
    report({ ...at, message: `${fn.address} is private to ${fn.owner} and cannot be called from ${callerService}.`, hint: "Make it internal or public, or move the call into its own service." });
  if (fn.visibility === "internal" && !fn.owner.startsWith("lib/") && platformOf(fn.owner) !== platformOf(callerService))
    report({ ...at, message: `${fn.address} is internal to platform ${platformOf(fn.owner)} and cannot be called from ${callerService}.`, hint: "Make it public, or call it from inside its platform." });
}

/** Simple cycles between services through their uses. */
function serviceCycles(entities: Record<Address, Entity>): Address[][] {
  const services = Object.values(entities).filter((e): e is Service => e.kind === "service");
  const next = (a: Address) => (entities[a] as Service).uses.map((u) => u.to).filter((t): t is Address => !!t && entities[t]?.kind === "service");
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
  if (p[0] === "platforms" && p[2] === "services") return createCommand(addr.service(p[1], p[3])) ?? undefined;
  if (p[0] === "libraries") return createCommand(addr.library(p[1])) ?? undefined;
  return undefined;
}

import type { z } from "zod";
import { listedIn, type Address } from "../address";
import { asyncApiAdapter } from "../contracts/asyncapi";
import { grpcAdapter } from "../contracts/grpc";
import { openApiAdapter } from "../contracts/openapi";
import { signatureAdapter } from "../contracts/signatures";
import type { ApiContract, AsyncApiContract, GrpcContract, SignatureContract } from "../contracts/types";
import { closest } from "../text";
import { classify, LAYOUT_HELP } from "./files";
import { parseYamlLocated, positionOf } from "./positions";
import { RegistrySchema, RENAMED_KEYS, SCHEMAS, type FileKind, type RegistryDoc } from "./schemas";
import type { Diagnostic } from "./types";

/** Keys that belong elsewhere than on a step: where to write them instead. */
const STEP_KEY_HINT: Record<string, string> = {
  parallel: "Only a group can run its steps side by side: put the steps in a group with parallel: true.",
  async: "async goes on a call: on the call that starts this group, or on a call inside the step.",
};

/** The result of reading one file. Cached per file, so only changed files are parsed again. */
export type ParsedFile =
  | { role: "entity"; file: string; kind: FileKind; address: Address; major?: number; doc: Record<string, unknown> | null; positions: Record<string, [number, number]>; diagnostics: Diagnostic[] }
  | { role: "openapi"; file: string; service: Address; major: number; contract: ApiContract | null; diagnostics: Diagnostic[] }
  | { role: "grpc"; file: string; service: Address; major: number; contract: GrpcContract | null; diagnostics: Diagnostic[] }
  | { role: "asyncapi"; file: string; service: Address; major: number; contract: AsyncApiContract | null; diagnostics: Diagnostic[] }
  | { role: "signatures"; file: string; owner: Address; contract: SignatureContract | null; diagnostics: Diagnostic[] }
  | { role: "registry"; file: string; doc: RegistryDoc | null; positions: Record<string, [number, number]>; diagnostics: Diagnostic[] }
  | { role: "unknown"; file: string; diagnostics: Diagnostic[] };

const invalid = (file: string, line: number, col: number, message: string, hint?: string): Diagnostic => ({ severity: "error", group: "Invalid files", file, line, col, message, hint });

function shapeKeys(schema: z.ZodType): string[] {
  const s = schema as unknown as { shape?: Record<string, unknown> };
  return Object.keys(s.shape ?? {});
}

type Path = (string | number)[];
type Issue = z.core.$ZodIssue;

/**
 * A list of steps holds steps and groups of steps. When an entry matches neither, report what is wrong
 * with the one it was meant to be, instead of a bare "invalid input".
 */
/** The value at a path of the parsed YAML, or undefined when nothing is written there. */
const valueAt = (data: unknown, path: Path) => path.reduce<unknown>((at, key) => (at as Record<string | number, unknown> | undefined)?.[key], data);

function explain(issues: readonly Issue[], data: unknown, prefix: Path = []): { issue: Issue; path: Path }[] {
  return issues.flatMap((issue) => {
    const path = [...prefix, ...(issue.path as Path)];
    if (issue.code !== "invalid_union" || !issue.errors.length) return [{ issue, path }];
    const value = valueAt(data, path);
    const isGroup = !!value && typeof value === "object" && ("group" in value || "steps" in value);
    // `string | list`: a list is judged as a list.
    const asList = Array.isArray(value) && issue.errors.length === 2;
    return explain(issue.errors[isGroup || asList ? 1 : 0], data, path);
  });
}

/** Gate 1–3 of validation for an entity file: syntax, kind vs location, strict schema; plus id vs file name. */
function parseEntity(source: string, file: string, kind: FileKind, address: Address, idFromPath: string, major?: number): ParsedFile {
  const diagnostics: Diagnostic[] = [];
  const base = { role: "entity" as const, file, kind, address, ...(major !== undefined ? { major } : {}) };
  const located = parseYamlLocated(source);
  for (const e of located.syntaxErrors) diagnostics.push(invalid(file, e.line, e.col, `YAML syntax: ${e.message}`));
  if (!located.data || typeof located.data !== "object" || Array.isArray(located.data)) {
    if (!diagnostics.length) diagnostics.push(invalid(file, 1, 1, "The file is empty or is not a YAML mapping."));
    return { ...base, doc: null, positions: located.positions, diagnostics };
  }
  const data = located.data as Record<string, unknown>;
  const pos = (path: (string | number)[]) => positionOf(located.positions, path);

  // Gate 2: the declared kind must match the folder the file is in.
  if (data.kind !== kind) {
    const [l, c] = pos(["kind"]);
    diagnostics.push(invalid(file, l, c, data.kind === undefined ? `"kind" is missing; a file here must declare kind: ${kind}.` : `kind is "${String(data.kind)}", but a file in this folder must be kind: ${kind}.`, LAYOUT_HELP));
    return { ...base, doc: null, positions: located.positions, diagnostics };
  }

  // The default line is named by the parent file, never by the version file itself.
  if (data.status === "current") {
    const [l, c] = pos(["status"]);
    const at = listedIn(address);
    diagnostics.push(invalid(file, l, c, "status: current is not written in a version file: the parent file names the default line.", at ? `Write status: live here, and list it in ${at.file}: ${at.key}: { ${at.id}: v${major ?? 0} }. npm run migrate-versions does both.` : "Write status: live."));
    data.status = "live";
  }

  // Gate 3: strict schema for this kind.
  const schema = SCHEMAS[kind];
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const known = shapeKeys(schema);
    for (const { issue, path } of explain(parsed.error.issues, data)) {
      if (issue.code === "unrecognized_keys") {
        for (const key of issue.keys) {
          const [l, c] = pos([...path, key]);
          const renamed = path.length === 0 ? RENAMED_KEYS[kind]?.[key] : undefined;
          const guess = path.length === 0 ? closest(key, known) : undefined;
          const onStep = path.includes("processes") && STEP_KEY_HINT[key];
          diagnostics.push(invalid(file, l, c, `Unknown key "${[...path, key].join(".")}".`, renamed ?? (guess ? `Did you mean "${guess}"?` : onStep || `Allowed keys here are defined by the ${kind} schema.`)));
        }
        continue;
      }
      const [l, c] = pos(path);
      const where = path.length ? `"${path.join(".")}"` : "The file";
      // Zod leaves the input out of its issues, so look in the file: a wrong type is not a missing key.
      const missing = issue.code === "invalid_type" && valueAt(data, path) === undefined;
      diagnostics.push(invalid(file, l, c, missing ? `${where} is required.` : `${where} ${issue.message}`));
    }
    return { ...base, doc: null, positions: located.positions, diagnostics };
  }

  // The id is declared in the file and must match the file or folder name.
  const doc = parsed.data as Record<string, unknown>;
  if (doc.id !== idFromPath) {
    const [l, c] = pos(["id"]);
    diagnostics.push(invalid(file, l, c, `id is "${String(doc.id)}" but the ${kind === "feature" || kind === "function" || kind === "resource" || kind === "client" ? "file" : "folder"} is named "${idFromPath}". They must match.`, `Rename one of them so both read "${idFromPath}" or "${String(doc.id)}".`));
    return { ...base, doc: null, positions: located.positions, diagnostics };
  }
  // A version folder holds one major line: v2/ holds 2.x.y.
  if (major !== undefined && Number(String(doc.version).split(".")[0]) !== major) {
    const [l, c] = pos(["version"]);
    diagnostics.push(invalid(file, l, c, `version is ${String(doc.version)}, but the folder v${major}/ holds the ${major}.x.y line.`, `Set version to ${major}.x.y, or move the file to v${String(doc.version).split(".")[0]}/ with npm run versions.`));
    return { ...base, doc: null, positions: located.positions, diagnostics };
  }
  return { ...base, doc, positions: located.positions, diagnostics };
}

/**
 * A contract folder holds one major line: contracts/v2/ holds info.version 2.x.y, or a proto package
 * ending .v2. A proto package without a .v<n> suffix is not checked. Warns, since the contract still loads.
 */
function lineMismatch(file: string, source: string, major: number, pkg?: string): Diagnostic[] {
  const warn = (message: string, hint: string, line = 1): Diagnostic[] => [{ severity: "warning", group: "Versions", file, line, col: 1, message, hint }];
  if (file.endsWith(".proto")) {
    const m = /\.v(\d+)$/.exec(pkg ?? "");
    if (!m || Number(m[1]) === major) return [];
    return warn(`package ${pkg} is line v${m[1]}, but the folder v${major}/ holds line v${major}.`, `Rename the package to end in .v${major}, or move the file to contracts/v${m[1]}/.`);
  }
  // info.version, written as a block or inline: the first "version:" after "info:".
  const info = /^info:[\s\S]*?\bversion:\s*["']?(\d+)\.[^\n]*/m.exec(source);
  if (!info || Number(info[1]) === major) return [];
  const line = source.slice(0, info.index + info[0].length).split("\n").length;
  return warn(`info.version is ${info[1]}.x, but the folder v${major}/ holds the ${major}.x.y line.`, `Set info.version to ${major}.x.y, or move the file to contracts/v${info[1]}/ with npm run versions.`, line);
}

/** Parses one file according to where it sits. Never throws. */
export async function parseFile(file: string, source: string): Promise<ParsedFile> {
  const role = classify(file);
  switch (role.role) {
    case "entity":
      return parseEntity(source, file, role.kind, role.address, role.idFromPath, role.major);
    case "openapi": {
      const r = await openApiAdapter.parse(source, file);
      return { role: "openapi", file, service: role.service, major: role.major, contract: r.value, diagnostics: [...r.diagnostics, ...lineMismatch(file, source, role.major)] };
    }
    case "grpc": {
      const r = await grpcAdapter.parse(source, file);
      return { role: "grpc", file, service: role.service, major: role.major, contract: r.value, diagnostics: [...r.diagnostics, ...lineMismatch(file, source, role.major, r.value?.package)] };
    }
    case "asyncapi": {
      const r = await asyncApiAdapter.parse(source, file);
      return { role: "asyncapi", file, service: role.service, major: role.major, contract: r.value, diagnostics: [...r.diagnostics, ...lineMismatch(file, source, role.major)] };
    }
    case "legacy-event":
      return { role: "unknown", file, diagnostics: [{ severity: "error", group: "Invalid files", file, line: 1, col: 1, message: "Event schemas now live in the service's asyncapi.yaml, so this file is not loaded.", hint: "Move the schema under components.messages.<name>.payload in asyncapi.yaml and add a channel for it." }] };
    case "registry": {
      const located = parseYamlLocated(source);
      const diagnostics: Diagnostic[] = located.syntaxErrors.map((e) => invalid(file, e.line, e.col, `YAML syntax: ${e.message}`));
      const parsed = RegistrySchema.safeParse(located.data ?? {});
      if (!parsed.success)
        for (const issue of parsed.error.issues) {
          const [l, c] = positionOf(located.positions, issue.path as (string | number)[]);
          diagnostics.push(invalid(file, l, c, `${issue.path.length ? `"${issue.path.join(".")}"` : "The file"} ${issue.code === "unrecognized_keys" ? `has unknown key(s): ${(issue as { keys: string[] }).keys.join(", ")}. Allowed: apiVersion, kind, clients, libraries.` : issue.message}`));
        }
      return { role: "registry", file, doc: parsed.success ? parsed.data : null, positions: located.positions, diagnostics };
    }
    case "moved":
      return { role: "unknown", file, diagnostics: [{ severity: "error", group: "Invalid files", file, line: 1, col: 1, message: `Versioned files live in version folders, so this file is not loaded. It belongs at ${role.to}.`, hint: "Move every file at once with npm run migrate-versions." }] };
    case "signatures": {
      const r = await signatureAdapter.parse(source, file);
      return { role: "signatures", file, owner: role.owner, contract: r.value, diagnostics: r.diagnostics };
    }
    default:
      return { role: "unknown", file, diagnostics: [{ severity: "error", group: "Invalid files", file, line: 1, col: 1, message: "This file is not in a known place, so it is not loaded.", hint: LAYOUT_HELP }] };
  }
}

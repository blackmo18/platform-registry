import { parseDocument } from "yaml";
import { VERSIONED_KINDS, expectedFile, isLibraryFunction, kindOf, libraryOf, listedIn, versionOf, withVersion, withoutVersion, type Address } from "../../src/core/address";
import { API_VERSION } from "../../src/core/model/schemas";
import { append } from "./yaml";
import { ScaffoldError, type Workspace } from "./workspace";

const isVersioned = (a: Address) => VERSIONED_KINDS.includes(kindOf(a)!);

/** The line a parent file lists for this address (`v2` → 2), or null when it lists none. */
export function listedLine(ws: Workspace, a: Address): number | null {
  const where = listedIn(a);
  if (!where || !ws.find(where.file)) return null;
  const line = parseDocument(ws.read(where.file)).toJS()?.[where.key]?.[where.id];
  const m = typeof line === "string" ? /^v(\d+)$/.exec(line) : null;
  return m ? Number(m[1]) : null;
}

/**
 * The address with its line spelled out: a bare feature, resource, library or client gets the line its
 * parent lists, and a library function the line of its library. Anything else is returned as it is.
 */
export function onListedLine(ws: Workspace, a: Address): Address {
  if (versionOf(a) !== null) return a;
  if (kindOf(a) === "function" && isLibraryFunction(a)) {
    const line = listedLine(ws, libraryOf(a)!);
    return line === null ? a : withVersion(a, line);
  }
  if (!isVersioned(a)) return a;
  const line = listedLine(ws, a);
  return line === null ? a : withVersion(a, line);
}

/** Whether the entity at this address exists: for a versioned kind, listed in its parent and on disk. */
export function exists(ws: Workspace, a: Address): boolean {
  if (isVersioned(a) && versionOf(a) === null && listedLine(ws, a) === null) return false;
  return !!ws.find(expectedFile(onListedLine(ws, a))!);
}

/** Adds `<id>: v<line>` to the map in the parent file that loads this address. registry.yaml is made when missing. */
export function list(ws: Workspace, a: Address, line: number): void {
  const where = listedIn(a)!;
  const taken = listedLine(ws, a);
  if (taken !== null) throw new ScaffoldError(`architecture/${where.file} already lists ${where.key}.${where.id}: v${taken}.`);
  if (!ws.find(where.file)) {
    if (where.parent !== "registry") throw new ScaffoldError(`architecture/${where.file} does not exist.`);
    ws.create(where.file, `# yaml-language-server: $schema=../schema/registry.schema.json\napiVersion: ${API_VERSION}\nkind: registry\n`);
  }
  ws.update(where.file, append(ws.read(where.file), [where.key], where.id, `v${line}`));
}

/** Refuses a new versioned entity whose folder or listing exists already. */
export function assertNew(ws: Workspace, a: Address): void {
  const bare = withoutVersion(a);
  const where = listedIn(bare)!;
  const home = expectedFile(bare)!.split("/").slice(0, -2).join("/");
  const taken = ws.list(home).find((d) => /^v\d+$/.test(d));
  const listed = listedLine(ws, bare);
  if (taken || listed !== null)
    throw new ScaffoldError(
      `${bare} exists already${taken ? ` (architecture/${home}/${taken}/)` : ""}${listed !== null ? `, listed in architecture/${where.file} as v${listed}` : ""}. ` +
        `Start a new line with npm run versions -- ${bare} --major.`,
    );
}

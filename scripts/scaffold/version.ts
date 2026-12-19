import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { VERSIONED_KINDS, expectedFile, isLibraryFunction, kindOf, listedIn, versionOf, withVersion, withoutVersion, type Address } from "../../src/core/address";
import { FILE_STATUSES } from "../../src/core/model/schemas";
import { listedLine } from "./listing";
import { setValue } from "./yaml";
import { ScaffoldError, Workspace, type Change } from "./workspace";

export interface VersionOptions {
  root: string;
  /**
   * A feature, resource, library or client (bare, or `@v<n>` for one line), or a service (`p/s`) with
   * `contract`.
   */
  address: string;
  /** Start the next major line as a draft copy of the default one. */
  major?: boolean;
  /** Start the next contract line of a service as a copy of its newest one. */
  contract?: boolean;
  /** Make this line (`@v<n>`) the one its parent loads: rewrites the parent's map entry. */
  makeDefault?: boolean;
  /** Set one line's status: draft, live, deprecated or archived. */
  status?: string;
  /** With makeDefault: calls to pin to the line that stops being the default, from movingCalls. */
  pin?: MovingCall[];
  dryRun?: boolean;
}

/** A reference by bare address, so it moves when the parent names another line. */
export interface MovingCall {
  file: string;
  line: number;
  ref: string;
  from: string;
  /** The step that calls it, or `uses` for a service's declared use. */
  step: string;
  /** What it reaches now: the bare address, or a function of the library being moved. */
  to: string;
}

/**
 * The references that would move if `address` (`…@v<n>`) became the default line: every call and
 * declared service use that names it by its bare address (for a library, any of its functions).
 * References pinned with @v<n> stay where they are. Empty when that line is already the default.
 */
export async function movingCalls(root: string, address: string): Promise<{ from: number | null; calls: MovingCall[] }> {
  const { ArchitectureLoader } = await import("../../src/core/model/load");
  const { model } = await new ArchitectureLoader(root).load();
  const bare = withoutVersion(address);
  const current = model.entities[bare] as { kind: string; major?: number } | undefined;
  if (!current || !VERSIONED_KINDS.includes(current.kind as never) || current.major === versionOf(address)) return { from: current?.major ?? null, calls: [] };
  const reaches = (to: string | null) => !!to && (to === bare || (current.kind === "library" && to.startsWith(`${bare}/`)));
  const unpinned = (ref: string) => !ref.includes("@v");
  const calls: MovingCall[] = [];
  for (const e of Object.values(model.entities)) {
    if (e.kind === "feature" || e.kind === "function")
      for (const st of (e as { steps: { id: string; calls: { to: string | null; ref: string; line: number }[] }[] }).steps)
        for (const c of st.calls) if (reaches(c.to) && unpinned(c.ref)) calls.push({ file: e.source.file, line: c.line, ref: c.ref, from: e.address, step: st.id, to: c.to! });
    if (e.kind === "service") {
      const text = readFileSync(path.join(root, e.source.file), "utf8").split("\n");
      for (const u of (e as { uses: { ref: string; to: string | null; origin: string }[] }).uses) {
        if (u.origin !== "declared" || !reaches(u.to) || !unpinned(u.ref)) continue;
        const i = text.findIndex((l) => new RegExp(`\\bto:\\s*["']?${u.ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']?\\s*(#.*)?$`).test(l));
        calls.push({ file: e.source.file, line: i + 1, ref: u.ref, from: e.address, step: "uses", to: u.to! });
      }
    }
  }
  return { from: current.major ?? null, calls };
}

/** Adds @v<major> to the reference written on each call's line. */
function pinCalls(ws: Workspace, calls: MovingCall[], major: number) {
  for (const c of calls) {
    const lines = ws.read(c.file).split("\n");
    const i = c.line - 1;
    const at = lines[i]?.indexOf(c.ref) ?? -1;
    if (at < 0) throw new ScaffoldError(`architecture/${c.file}:${c.line} no longer says ${c.ref}; run the command again.`);
    // A library function carries the line on its library: lib/shared@v1/validate-uuid.
    const pinned = isLibraryFunction(c.to) ? withVersion(c.to, major) : `${c.ref}@v${major}`;
    lines[i] = `${lines[i].slice(0, at)}${pinned}${lines[i].slice(at + c.ref.length)}`;
    ws.update(c.file, lines.join("\n"));
  }
}

const lineOf = (dir: string) => Number(/^v(\d+)$/.exec(dir)?.[1] ?? NaN);
const statusLine = (status: string) => `status: ${status}`;
/** Sets `status:`, keeping any comment after it; adds the key under `version:` when it is missing. */
const setStatus = (text: string, status: string) =>
  /^status:/m.test(text) ? text.replace(/^status:[ \t]*[^\s#]*/m, statusLine(status)) : text.replace(/^(version:.*)$/m, `$1\n${statusLine(status)}`);
const setVersion = (text: string, version: string) => text.replace(/^version:\s*\S+/m, `version: ${version}`);

/** The lines of a versioned entity's folder, oldest first, with each file's text and status. */
function linesOf(ws: Workspace, address: Address) {
  const bare = withoutVersion(address);
  const first = expectedFile(withVersion(bare, 0))!.split("/");
  const name = first[first.length - 1];
  const dir = first.slice(0, -2).join("/");
  const lines = ws.list(dir).map(lineOf).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b).map((n) => {
    const file = `${dir}/v${n}/${name}`;
    const text = ws.find(file) ? ws.read(file) : "";
    return { n, file, text, status: /^status:\s*([a-z]+)/m.exec(text)?.[1] ?? "" };
  });
  if (!lines.length) throw new ScaffoldError(`${bare} has no version folders in architecture/${dir}/. Create it with npm run new -- ${kindOf(bare)} ${bare}.`);
  return { dir, lines };
}

/** Copies a version folder, sub-folders too, passing each file through `edit`. */
function copyFolder(ws: Workspace, from: string, to: string, edit: (name: string, text: string) => string) {
  for (const name of ws.list(from)) {
    if (statSync(path.join(ws.root, from, name)).isDirectory()) copyFolder(ws, `${from}/${name}`, `${to}/${name}`, edit);
    else ws.create(`${to}/${name}`, edit(name, ws.read(`${from}/${name}`)));
  }
}

/**
 * `npm run versions`: starts a new major line of a feature, resource, library or client, or of a
 * service's contracts; makes a line the default its parent loads; or changes one line's status.
 * Writes all of its files or, when anything is wrong, none.
 */
export function version(o: VersionOptions): Change[] {
  const ws = new Workspace(o.root);
  const kind = kindOf(o.address);
  const asked = [o.major, o.contract, o.makeDefault, o.status !== undefined].filter(Boolean).length;
  if (asked !== 1) throw new ScaffoldError("Say what to do: --major, --default, --contract or --status <status>.");

  if (o.contract) {
    if (kind !== "service") throw new ScaffoldError(`--contract takes a service address (<platform>/<service>), not ${o.address}.`);
    const [p, s] = o.address.split("/");
    const base = `platforms/${p}/services/${s}/contracts`;
    const lines = ws.list(base).map(lineOf).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b);
    if (!lines.length) throw new ScaffoldError(`${o.address} has no contract line in architecture/${base}/ to copy. Add a feature with --entry, which writes one.`);
    const from = lines[lines.length - 1];
    const next = from + 1;
    copyFolder(ws, `${base}/v${from}`, `${base}/v${next}`, (name, text) =>
      name.endsWith(".proto")
        ? text.replace(/^(\s*package\s+[\w.]*?)(?:\.v\d+)?\s*;/m, `$1.v${next};`)
        : text.replace(/^(info:\s*\n(?:[ \t]+.*\n)*?[ \t]+version:\s*)["']?[^\s"']+["']?/m, `$1${next}.0.0`));
    return ws.commit(!!o.dryRun);
  }

  if (!kind || !VERSIONED_KINDS.includes(kind))
    throw new ScaffoldError(`${o.address} is not a feature, resource, library or client address. Contracts: <platform>/<service> --contract.`);
  const bare = withoutVersion(o.address);
  const { dir, lines } = linesOf(ws, o.address);
  const where = listedIn(bare)!;
  const listed = listedLine(ws, bare);

  if (o.major) {
    const from = lines.find((l) => l.n === listed) ?? lines[lines.length - 1];
    const next = lines[lines.length - 1].n + 1;
    const own = from.file.split("/").pop();
    copyFolder(ws, `${dir}/v${from.n}`, `${dir}/v${next}`, (name, text) => (name === own ? setStatus(setVersion(text, `${next}.0.0`), "draft") : text));
    return ws.commit(!!o.dryRun);
  }

  const n = versionOf(o.address);
  const target = lines.find((l) => l.n === (n ?? listed));
  const names = lines.map((l) => `v${l.n} (${l.status}${l.n === listed ? ", default" : ""})`).join(", ");
  if (!target) throw new ScaffoldError(`${o.address} names no line. Lines: ${names}.`);

  if (o.makeDefault) {
    if (n === null) throw new ScaffoldError(`Say which line: ${bare}@v<n> --default. Lines: ${names}.`);
    if (target.status === "draft" || target.status === "archived")
      throw new ScaffoldError(`${bare}@v${n} is ${target.status}, so it cannot be the default. Make it live first: npm run versions -- ${bare}@v${n} --status live.`);
    if (!ws.find(where.file)) throw new ScaffoldError(`architecture/${where.file} does not exist.`);
    ws.update(where.file, setValue(ws.read(where.file), [where.key, where.id], `v${n}`));
    if (o.pin?.length) {
      if (listed === null || listed === n) throw new ScaffoldError(`${bare} has no other default line, so there is nothing to pin calls to.`);
      pinCalls(ws, o.pin, listed);
    }
    return ws.commit(!!o.dryRun);
  }

  const status = o.status!;
  if (status === "current")
    throw new ScaffoldError(`The default line is named in architecture/${where.file} (${where.key}: ${where.id}), not by a status. Use: npm run versions -- ${bare}@v<n> --default.`);
  if (!(FILE_STATUSES as readonly string[]).includes(status)) throw new ScaffoldError(`"${status}" is not a status. Use one of: ${FILE_STATUSES.join(", ")}.`);
  if (target.n === listed && (status === "draft" || status === "archived"))
    throw new ScaffoldError(`v${target.n} is the default line of ${bare}, so it cannot be ${status}. Make another line the default first (--default).`);
  ws.update(target.file, setStatus(target.text, status));
  return ws.commit(!!o.dryRun);
}

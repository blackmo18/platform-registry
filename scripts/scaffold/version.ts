import { expectedFile, kindOf, versionOf, withoutVersion, type Address } from "../../src/core/address";
import { STATUSES } from "../../src/core/model/schemas";
import { ScaffoldError, Workspace, type Change } from "./workspace";

export interface VersionOptions {
  root: string;
  /** A feature (`p/s/f`, or `p/s/f@v<n>` for one line), or a service (`p/s`) with `contract`. */
  address: string;
  /** Start the next major line as a draft copy of the current one. */
  major?: boolean;
  /** Start the next contract line of a service as a copy of its newest one. */
  contract?: boolean;
  /** Set one line's status; making it current makes the old current line live. */
  status?: string;
  /** With status current: calls to pin to the line that stops being current, from movingCalls. */
  pin?: MovingCall[];
  dryRun?: boolean;
}

/** A call that names a feature by its bare address, so it moves when another line becomes current. */
export interface MovingCall {
  file: string;
  line: number;
  ref: string;
  from: string;
  step: string;
}

/**
 * The calls that would move if `address` (`p/s/f@v<n>`) became current: every step that calls the
 * feature by its bare address. Calls pinned with @v<n> stay where they are. Empty when that line is
 * already current.
 */
export async function movingCalls(root: string, address: string): Promise<{ from: number | null; calls: MovingCall[] }> {
  const { ArchitectureLoader } = await import("../../src/core/model/load");
  const { model } = await new ArchitectureLoader(root).load();
  const bare = withoutVersion(address);
  const current = model.entities[bare] as { kind: string; major?: number } | undefined;
  if (current?.kind !== "feature" || current.major === versionOf(address)) return { from: current?.major ?? null, calls: [] };
  const calls: MovingCall[] = [];
  for (const e of Object.values(model.entities)) {
    if (e.kind !== "feature" && e.kind !== "function") continue;
    for (const st of (e as { steps: { id: string; calls: { to: string | null; ref: string; line: number }[] }[] }).steps)
      for (const c of st.calls)
        if (c.to === bare && versionOf(c.ref) === null) calls.push({ file: e.source.file, line: c.line, ref: c.ref, from: e.address, step: st.id });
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
    lines[i] = `${lines[i].slice(0, at)}${c.ref}@v${major}${lines[i].slice(at + c.ref.length)}`;
    ws.update(c.file, lines.join("\n"));
  }
}

const lineOf = (dir: string) => Number(/^v(\d+)$/.exec(dir)?.[1] ?? NaN);
const statusLine = (status: string) => `status: ${status}`;
/** Sets `status:`, keeping any comment after it; adds the key under `version:` when it is missing. */
const setStatus = (text: string, status: string) =>
  /^status:/m.test(text) ? text.replace(/^status:[ \t]*[^\s#]*/m, statusLine(status)) : text.replace(/^(version:.*)$/m, `$1\n${statusLine(status)}`);
const setVersion = (text: string, version: string) => text.replace(/^version:\s*\S+/m, `version: ${version}`);

/** The lines of a feature folder, oldest first, with each file's text and status. */
function featureLines(ws: Workspace, address: Address) {
  const dir = expectedFile(withoutVersion(address))!.split("/").slice(0, -2).join("/");
  const lines = ws.list(dir).map(lineOf).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b).map((n) => {
    const file = `${dir}/v${n}/feature.yaml`;
    const text = ws.find(file) ? ws.read(file) : "";
    return { n, file, text, status: /^status:\s*([a-z]+)/m.exec(text)?.[1] ?? "" };
  });
  if (!lines.length) throw new ScaffoldError(`${withoutVersion(address)} has no version folders in architecture/${dir}/. Create it with npm run new -- feature ${withoutVersion(address)}.`);
  return { dir, lines };
}

/** Copies every file of a version folder to a new one, passing each through `edit`. */
function copyFolder(ws: Workspace, from: string, to: string, edit: (name: string, text: string) => string) {
  for (const name of ws.list(from)) ws.create(`${to}/${name}`, edit(name, ws.read(`${from}/${name}`)));
}

/**
 * `npm run versions`: starts a new major line of a feature or of a service's contracts, or changes
 * the status of one line. Writes all of its files or, when anything is wrong, none.
 */
export function version(o: VersionOptions): Change[] {
  const ws = new Workspace(o.root);
  const kind = kindOf(o.address);
  const asked = [o.major, o.contract, o.status !== undefined].filter(Boolean).length;
  if (asked !== 1) throw new ScaffoldError("Say what to do: --major, --contract or --status <status>.");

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

  if (kind !== "feature") throw new ScaffoldError(`${o.address} is not a feature address (<platform>/<service>/<feature>).`);
  const { dir, lines } = featureLines(ws, o.address);

  if (o.major) {
    const current = lines.find((l) => l.status === "current") ?? lines[lines.length - 1];
    const next = lines[lines.length - 1].n + 1;
    copyFolder(ws, `${dir}/v${current.n}`, `${dir}/v${next}`, (name, text) => (name === "feature.yaml" ? setStatus(setVersion(text, `${next}.0.0`), "draft") : text));
    return ws.commit(!!o.dryRun);
  }

  const status = o.status!;
  if (!(STATUSES as readonly string[]).includes(status)) throw new ScaffoldError(`"${status}" is not a status. Use one of: ${STATUSES.join(", ")}.`);
  const n = versionOf(o.address) ?? lines.find((l) => l.status === "current")?.n;
  const target = lines.find((l) => l.n === n);
  if (!target) throw new ScaffoldError(`${o.address} names no line. Lines: ${lines.map((l) => `v${l.n} (${l.status})`).join(", ")}.`);
  ws.update(target.file, setStatus(target.text, status));
  // One line is current: the one that was becomes live.
  if (status === "current") {
    const old = lines.find((l) => l !== target && l.status === "current");
    if (old) ws.update(old.file, setStatus(old.text, "live"));
    if (o.pin?.length) {
      if (!old) throw new ScaffoldError(`No other line of ${withoutVersion(o.address)} is current, so there is nothing to pin calls to.`);
      pinCalls(ws, o.pin, old.n);
    }
  }
  return ws.commit(!!o.dryRun);
}

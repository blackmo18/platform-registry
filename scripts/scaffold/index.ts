import { ID_PATTERN, VERSIONED_KINDS, expectedFile, kindOf, libraryOf, scopeOf, withVersion, type Address } from "../../src/core/address";
import { functionNameFor } from "../../src/core/entry";
import { assertNew, exists, list, onListedLine } from "./listing";
import { fn } from "./entries/fn";
import { grpc } from "./entries/grpc";
import { http, webhook } from "./entries/http";
import { queue, topic } from "./entries/message";
import { cron, every } from "./entries/schedule";
import type { EntryContext, EntryPlan } from "./entries/types";
import { asyncApiSkeleton, body, headerOf, protoSkeleton, withHeader } from "./templates";
import { setStatus } from "./version";
import { ScaffoldError, Workspace, type Change } from "./workspace";
import { toYaml } from "./yaml";

export { ScaffoldError, type Change };

export interface NewOptions {
  kind: string;
  address: string;
  /** The architecture folder. */
  root: string;
  /** Features only: how it starts, e.g. http:post, queue:sqs, cron. */
  entry?: string;
  /** Create the platform, service or library above it when missing. */
  createParent?: boolean;
  /** http and webhook: the route. */
  path?: string;
  /** webhook: who sends. queue and topic: the channel to consume. */
  from?: string;
  /** Features only: a design that isn't built yet, so status: draft. */
  draft?: boolean;
  dryRun?: boolean;
}

/** --entry values, by the word before the colon. */
const ENTRIES: Record<string, (detail: string | undefined, ctx: EntryContext) => EntryPlan | Promise<EntryPlan>> = { http, grpc, cron, every, queue, topic, webhook, fn };
export const ENTRY_USAGE = "http:<method>, grpc, cron[:\"<expression>\"], every:<interval>, queue[:<broker>], topic[:<broker>], webhook, fn";

function normalise(kind: string, a: string): Address {
  const p = a.split("/");
  if (kind === "resource" && p.length === 2 && p[1] !== "res") return `${p[0]}/res/${p[1]}`;
  // A bare `rules` is a global library; `school/lib/rules` and `school/roster/lib/rules` say their level.
  if (kind === "library" && !p.includes("lib")) return `lib/${a}`;
  if (kind === "client" && p[0] !== "client") return `client/${a}`;
  return a;
}

/** What must exist above an address, outermost first. */
function parentsOf(address: Address): Address[] {
  const p = address.split("/");
  const scoped = () => {
    const sc = scopeOf(address);
    return !sc?.owner ? [] : sc.level === "platform" ? [p[0]] : [p[0], sc.owner];
  };
  switch (kindOf(address)) {
    case "service": return [p[0]];
    case "resource":
    case "library": return scoped();
    case "feature": return [p[0], `${p[0]}/${p[1]}`];
    case "function": {
      const lib = libraryOf(address);
      return lib ? [...parentsOf(lib), lib] : [p[0], `${p[0]}/${p[1]}`];
    }
    default: return [];
  }
}

function checkIds(address: Address) {
  const markers = new Set(["fn", "res", "lib", "client"]);
  const bad = address.split("/").find((s) => !markers.has(s) && !ID_PATTERN.test(s));
  if (bad !== undefined) throw new ScaffoldError(`"${bad}" is not a valid id: use lower-case letters, digits and single dashes.`);
}

/** The newest contract line of a service folder: contracts/v<n>/, or contracts/v0/ when it has none yet. */
export function contractDirOf(ws: Workspace, serviceDir: string): string {
  const lines = ws.list(`${serviceDir}/contracts`).map((d) => /^v(\d+)$/.exec(d)?.[1]).filter((n): n is string => n !== undefined).map(Number);
  return `${serviceDir}/contracts/v${lines.length ? Math.max(...lines) : 0}`;
}

const versioned = (a: Address) => VERSIONED_KINDS.includes(kindOf(a)!);

/**
 * Where a new entity goes. A feature, resource, library or client starts as line 0 (`<id>/v0/`), unless some
 * line of it exists or its parent lists it. A library function goes into the line its library's parent lists.
 */
function fileFor(ws: Workspace, address: Address): string {
  if (versioned(address)) {
    assertNew(ws, address);
    return expectedFile(withVersion(address, 0))!;
  }
  return expectedFile(onListedLine(ws, address))!;
}

/** Writes the entity's file and, for a versioned kind, lists line 0 in its parent's map in the same run. */
function createEntity(ws: Workspace, address: Address, content = body(address), draft = false) {
  const rel = fileFor(ws, address);
  ws.create(rel, withHeader(ws.root, rel, kindOf(address)!, draft ? setStatus(content, "draft") : content));
  if (versioned(address)) list(ws, address, 0);
}

/** A message or proto contract file on its own: not an entity, so it has no id or schema header. */
function createContract(ws: Workspace, kind: "asyncapi" | "proto", address: string) {
  const p = address.split("/");
  if (p.length !== (kind === "asyncapi" ? 2 : 3) || !p.every((x) => ID_PATTERN.test(x)))
    throw new ScaffoldError(kind === "asyncapi" ? "Usage: npm run new -- asyncapi <platform>/<service>" : "Usage: npm run new -- proto <platform>/<service>/<file-name>");
  const dir = contractDirOf(ws, `platforms/${p[0]}/services/${p[1]}`);
  const rel = `${dir}/${kind === "asyncapi" ? "asyncapi.yaml" : `${p[2]}.proto`}`;
  ws.create(rel, kind === "asyncapi" ? asyncApiSkeleton(`${p[0]}/${p[1]}`, dir) : protoSkeleton(p[2], dir));
}

async function createFeatureWithEntry(ws: Workspace, address: Address, o: NewOptions) {
  const [platform, service, feature] = address.split("/");
  const [type, ...rest] = o.entry!.split(":");
  const make = Object.hasOwn(ENTRIES, type) ? ENTRIES[type] : undefined;
  if (!make) throw new ScaffoldError(`Unknown entry "${o.entry}". Use one of: ${ENTRY_USAGE}.`);
  // Fails before any contract is touched when the feature is already there.
  fileFor(ws, address);
  const dir = `platforms/${platform}/services/${service}`;
  const ctx: EntryContext = { ws, platform, service, feature, dir, contractDir: contractDirOf(ws, dir), path: o.path, from: o.from };
  const plan = await make(rest.join(":") || undefined, ctx);
  const { entry, outcome, processes } = plan;
  // A service with several contract lines needs to be told which one the entry is in; a feature with no endpoint is in none.
  const lines = ws.list(`${dir}/contracts`).filter((d) => /^v\d+$/.test(d));
  const contract = lines.length > 1 && !("fn" in entry) ? { contract: ctx.contractDir.split("/").pop() } : {};
  createEntity(ws, address, toYaml({ ...headerOf("feature", feature), summary: "What this feature does.", ...contract, entry: { ...entry, ...("fn" in entry ? {} : { fn: { name: functionNameFor(feature), visibility: "private" } }) }, ...(outcome ? { outcome } : {}), processes }), o.draft);
}

/** Creates the files for `npm run new`. Writes all of them or, when anything is wrong, none. */
export async function scaffold(o: NewOptions): Promise<Change[]> {
  const ws = new Workspace(o.root);
  if (o.entry && o.kind !== "feature") throw new ScaffoldError("Only a feature takes --entry.");
  if (o.draft && o.kind !== "feature") throw new ScaffoldError("Only a feature takes --draft: it is what gets designed before it is built.");
  if (o.kind === "asyncapi" || o.kind === "proto") {
    createContract(ws, o.kind, o.address);
    return ws.commit(!!o.dryRun);
  }
  const address = normalise(o.kind, o.address);
  if (kindOf(address) !== o.kind || o.kind === "event")
    throw new ScaffoldError(`"${o.address}" is not a ${o.kind} address (it reads as ${kindOf(address) ?? "nothing"}). See the examples at the top of scripts/new.ts.`);
  checkIds(address);

  for (const parent of parentsOf(address)) {
    if (exists(ws, parent)) continue;
    if (o.createParent) createEntity(ws, parent);
    // Without --entry the command only writes the one file it was asked for, as it always has.
    else if (o.entry) throw new ScaffoldError(`${parent} does not exist. Create it: npm run new -- ${kindOf(parent)} ${parent}\nOr add --create-parent to this command.`);
  }
  if (o.entry) await createFeatureWithEntry(ws, address, o);
  else createEntity(ws, address, undefined, o.draft);
  return ws.commit(!!o.dryRun);
}

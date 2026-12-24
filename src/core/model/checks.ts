import { kindOf, libraryOf, platformOf, scopeOf, serviceOf, VERSIONED_KINDS, withoutVersion, type Address } from "../address";
import type { Contracts } from "../entry";
import type { Client, Entity, Feature, FunctionEntity, Library, Loc, Report, Resource, Service, Status, VersionRef } from "./types";

/** Rules about entities that are already linked: who may use what, service cycles, and versions. `link` calls them. */

/**
 * A library or library function may only be used from inside the platform or service whose folder declares it.
 * Resources: platform ones stay shared (other platforms read their topics), service ones are private to the service.
 */
export function checkScope(target: Address, callerService: Address, at: Loc, report: Report) {
  const sc = scopeOf(target);
  if (!sc || sc.level === "global" || (sc.level === "platform" && kindOf(target) === "resource")) return;
  if (sc.level === "platform" && platformOf(callerService) !== sc.owner)
    report({ ...at, message: `${target} belongs to platform ${sc.owner} and can't be used from ${callerService}.`, hint: `Move it up to the top-level libraries/ folder, or use it from inside ${sc.owner}.` });
  if (sc.level === "service" && callerService !== sc.owner)
    report({ ...at, message: `${target} belongs to service ${sc.owner} and can't be used from ${callerService}.`, hint: `Move it up to platforms/${platformOf(sc.owner!)}/${kindOf(target) === "resource" ? "resources" : "libraries"}/, or use it from inside ${sc.owner}.` });
}

export function checkVisibility(fn: FunctionEntity, callerService: Address, at: Loc, report: Report) {
  if (fn.visibility === "private" && libraryOf(fn.address))
    report({ ...at, message: `${fn.address} is private to its library and can't be called from a step.`, hint: "Make it internal or public, or call a public function of the library instead." });
  else if (fn.visibility === "private" && fn.owner !== callerService)
    report({ ...at, message: `${fn.address} is private to ${fn.owner} and cannot be called from ${callerService}.`, hint: "Make it internal or public, or move the call into its own service." });
  if (fn.visibility === "internal" && scopeOf(fn.address)?.level !== "global" && platformOf(fn.owner) !== platformOf(callerService))
    report({ ...at, message: `${fn.address} is internal to platform ${platformOf(fn.owner)} and cannot be called from ${callerService}.`, hint: "Make it public, or call it from inside its platform." });
}

/** Simple cycles between services through their uses. */
export function serviceCycles(entities: Record<Address, Entity>): Address[][] {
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
export function checkVersions(entities: Record<Address, Entity>, lineUsers: Map<string, Status[]>, contracts: Contracts, report: Report) {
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

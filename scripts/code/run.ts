import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { stringify } from "yaml";
import { codeProblem, codeText, inRepo, parseCode, repoOf, repoText } from "../../src/core/code-ref";
import { find, findInText, isOwner, mapHeader, mapPath, ownEntries, repoOfScope, routeText, suggest, targetOf, where, type Hit } from "../../src/core/code-search";
import { ArchitectureLoader } from "../../src/core/model/load";
import { closest, slug } from "../../src/core/text";
import { ScaffoldError } from "../scaffold/workspace";
import { parsed, setKey } from "../scaffold/yaml";
import { Checkout } from "./checkout";
import { freshMap, mapDirOf, mappedScopes, readMap, writeMap } from "./map";
import { checkLink, verify } from "./verify";

export const USAGE = `Usage: npm run -s code -- <command>
  where <feature>#<step>                          the file and function of a step (also a feature, or a link copied from the app)
  find <text>                                     steps by file, symbol, error code or words
  find -                                          the same for a stack trace or log on stdin
  suggest <service> | <feature>[#<step>] --repo <checkout>   likely code for steps with no code:
  set <feature>#<step> <path#symbol>… [--repo <checkout>] [--planned]   write the link into the YAML
  verify <service> --repo <checkout>              is every linked file and symbol still there
  index [<service>] [--repo <checkout>]           write the reference file, code-map/<platform>/<service>.tsv
  route <service> [--repo <checkout>]             which search to use for this service
Options: --repo <root of a local checkout>  --all  --json
Exit: 0 found · 1 not found, or a broken link · 2 wrong usage`;

const TOP = 5;
export interface Io {
  root: string;
  out: (line: string) => void;
  stdin: () => string;
}

/** Runs one command and returns its exit code. */
export async function run(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { repo: { type: "string" }, all: { type: "boolean" }, json: { type: "boolean" }, planned: { type: "boolean" } } });
  const [command, ...rest] = positionals;
  const wrong = (message: string): never => {
    throw new ScaffoldError(message);
  };
  const { model: m } = await new ArchitectureLoader(io.root).load();
  const maps = mapDirOf(io.root);
  const { out } = io;
  const say = <T,>(rows: T[], line: (x: T) => string, none: string): number => {
    const shown = values.all ? rows : rows.slice(0, TOP);
    if (values.json) out(JSON.stringify(shown));
    else {
      for (const x of shown) out(line(x));
      if (rows.length > shown.length) out(`+${rows.length - shown.length} more (--all)`);
      if (!rows.length) out(none);
    }
    return rows.length ? 0 : 1;
  };
  const scopeOf = (text: string | undefined): string => {
    if (!text) wrong(`${command} needs a service, such as student/student.\n${USAGE}`);
    if (m.entities[text!] && isOwner(m.entities[text!])) return text!;
    const all = Object.values(m.entities).filter(isOwner).map((e) => e.address);
    const guess = all.find((a) => a.endsWith(`/${text}`)) ?? closest(text!, all);
    return wrong(`${text} is not a service or library.${guess ? ` Did you mean ${guess}?` : ""}`);
  };
  /** The service whose checkout holds a feature's or function's code. */
  const scopeFor = (owner: string) => [...Object.values(m.entities)].filter(isOwner).map((e) => e.address).filter((a) => ownEntries(m, a).some((e) => e.owner === owner)).sort((a, b) => a.length - b.length)[0];
  const checkout = (scope: string) => {
    if (!values.repo) wrong(`${command} needs --repo <root of a local checkout of ${repoOfScope(m, scope) ? repoText({ ...repoOfScope(m, scope)!, folder: "" }) : scope}>.`);
    return new Checkout(path.resolve(values.repo!), repoOfScope(m, scope)?.folder ?? "");
  };
  const checkouts = new Map<string, Checkout | null>();
  /** One line per linked file: path from the root of the repo, with the line it is on now when --repo is given. */
  const lineOf = (h: Hit) => {
    const repo = repoOf(m.entities, h.entry.owner);
    const files = h.entry.code.length ? (h.ref ? [h.ref] : h.entry.code) : [];
    const at = files.map((c) => {
      let now = "";
      if (values.repo && repo) {
        if (!checkouts.has(repo.folder)) {
          try {
            checkouts.set(repo.folder, new Checkout(path.resolve(values.repo), repo.folder));
          } catch {
            // A hit in another repo than the one given: shown without its line.
            checkouts.set(repo.folder, null);
          }
        }
        const co = checkouts.get(repo.folder);
        if (co?.read(c.path) === null) now = h.entry.planned ? " (not built yet)" : " (not in this checkout: run code verify)";
        else if (co && c.symbol) {
          const p = co.place(c.path, c.symbol);
          now = p ? `:${p.line}${p.declared ? "" : " (mentioned, declaration not found)"}` : h.entry.planned ? " (not built yet)" : " (symbol not found: run code verify)";
        }
      }
      return `${inRepo(repo, c)}${now}${c.symbol ? `  ${c.symbol}` : ""}${h.entry.planned && !now ? "  (planned)" : ""}`;
    });
    return `${at.length ? at.join(" + ") : "no code: yet"}  <- ${h.entry.address}  [${h.why}${h.line ? `, line ${h.line} in the text` : ""}]`;
  };

  switch (command) {
    case "where": {
      if (rest.length !== 1) wrong(`where takes one address: <platform>/<service>/<feature>#<step>.\n${USAGE}`);
      const r = where(m, rest[0]);
      if ("error" in r) return wrong(r.error);
      const scope = scopeFor(r.address.split("#")[0]);
      return say(r.hits, lineOf, `${r.address} has no code: link, and neither has what it calls, its group or its feature. Next: npm run -s code -- suggest ${r.address} --repo <checkout of ${scope ?? "its service"}>`);
    }
    case "find": {
      if (!rest.length) wrong(`find needs text, or - to read a stack trace from stdin.\n${USAGE}`);
      const trace = rest[0] === "-";
      const hits = trace ? findInText(m, io.stdin()) : find(m, rest.join(" "));
      return say(hits, lineOf, trace ? "No linked file or symbol is named in this text. Next: code find <words or error code>, or code suggest." : `Nothing matches "${rest.join(" ")}". Next: code suggest <service> --repo <checkout>, then your own search.`);
    }
    case "suggest": {
      if (rest.length !== 1) wrong(`suggest takes a service, a feature or a step.\n${USAGE}`);
      let scope: string;
      let only: (a: string) => boolean = () => true;
      if (m.entities[rest[0]] && isOwner(m.entities[rest[0]])) scope = rest[0];
      else {
        const t = targetOf(m, rest[0]);
        if ("error" in t) return wrong(t.error);
        const { owner, part } = t;
        scope = scopeFor(owner.address);
        only = part ? (a) => a === `${owner.address}#${part.id}` : (a) => a.startsWith(`${owner.address}#`);
      }
      const c = checkout(scope);
      const open = ownEntries(m, scope).filter((e) => e.kind === "step" && !e.code.length && only(e.address));
      if (!open.length) {
        out("Every step here has a code: link.");
        return 0;
      }
      const found = suggest(m, open, c.withSymbols());
      const folder = repoOfScope(m, scope);
      return say(found, (s) => `${s.score}  ${inRepo(folder, s.ref)}${s.ref.symbol ? `${at(c.place(s.ref.path, s.ref.symbol))}  ${s.ref.symbol}` : ""}  <- ${s.entry.address}  [${s.words.join(", ")}]`, `No file shares enough words with ${open.length === 1 ? open[0].address : `these ${open.length} steps`}. Next: your own search, in this repo only, then code set.`);
    }
    case "set": {
      const [target, ...refs] = rest;
      if (!target || !refs.length) wrong(`set takes an address and at least one path#symbol.\n${USAGE}`);
      for (const r of refs) if (codeProblem(r)) wrong(`"${r}" ${codeProblem(r)}.`);
      const t = targetOf(m, target);
      if ("error" in t) return wrong(t.error);
      const { owner, part } = t;
      if (owner.kind === "feature" && owner.status === "archived") wrong(`${owner.address} is archived: an archived line is a record and is not changed.`);
      const scope = scopeFor(owner.address);
      const address = part ? `${owner.address}#${part.id}` : owner.address;
      const entry = ownEntries(m, scope).find((e) => e.address === address)!;
      if (values.planned && !entry.planned) wrong(`${owner.address} is served, so its code exists: --planned is for a draft. Give --repo to check the link instead.`);
      let checked = "";
      if (values.repo) {
        const missing = refs.map((r) => checkLink(checkout(scope), { ...entry, planned: false }, parseCode(r))).filter((x) => x.state === "broken");
        if (missing.length && !values.planned) {
          out(`Not written: ${missing.map((x) => `${x.why}${x.found?.length ? ` (found ${x.found.join(", ")})` : ""}`).join("; ")}.${entry.planned ? " Add --planned if it is still to be written." : ""}`);
          return 1;
        }
      } else if (!values.planned) checked = " Not checked against the code: give --repo to do that.";
      const file = path.join(io.root, owner.source.file);
      const source = readFileSync(file, "utf8");
      const value = (refs.length === 1 ? stringify(refs[0], { lineWidth: 0 }) : stringify(refs, { collectionStyle: "flow", lineWidth: 0 })).trim();
      writeFileSync(file, setKey(source, part ? pathOf(source, part.id) : [], "code", value, part ? ("label" in part ? ["label", "does"] : ["group", "id", "description"]) : ["name", owner.kind === "feature" ? "summary" : "description"]));
      const after = (await new ArchitectureLoader(io.root).load()).model;
      writeMap(after, maps, scope);
      out(`${address} -> ${refs.join(", ")}  (architecture/${owner.source.file}).${checked}`);
      return 0;
    }
    case "verify": {
      const scope = scopeOf(rest[0]);
      const c = checkout(scope);
      const { checks, unlinked } = verify(m, scope, c);
      const bad = checks.filter((x) => x.state === "broken");
      if (values.json) {
        out(JSON.stringify({ checks: checks.map((x) => ({ address: x.entry.address, code: codeText(x.ref), state: x.state, line: x.place?.line, why: x.why, found: x.found })), unlinked: unlinked.map((e) => e.address) }));
        return bad.length ? 1 : 0;
      }
      const word = { broken: "broken", planned: "not built yet", unsure: "unsure", built: "built" } as const;
      const rows = checks.filter((x) => values.all || x.state !== "built").sort((a, b) => order(a.state) - order(b.state));
      const shown = values.all ? rows : rows.slice(0, 20);
      for (const x of shown) out(`${word[x.state]}  ${x.entry.address}  ${codeText(x.ref)}${x.place && x.state === "built" ? `  line ${x.place.line}` : ""}${x.why ? `  (${x.why}${x.found?.length ? `; now in ${x.found.join(", ")}?` : ""})` : ""}`);
      if (rows.length > shown.length) out(`+${rows.length - shown.length} more (--all)`);
      const ok = checks.filter((x) => x.state === "built" || x.state === "unsure").length;
      const next = checks.find((x) => x.state === "planned");
      out(`${scope}: built ${ok} of ${checks.length} linked${bad.length ? `, ${bad.length} broken` : ""}${unlinked.length ? ` · ${unlinked.length} step(s) with no code:${values.all ? ` ${unlinked.map((e) => e.address).join(", ")}` : ""}` : ""}${next ? ` · next to build: ${next.entry.address}` : ""}`);
      return bad.length ? 1 : 0;
    }
    case "index": {
      const scopes = rest[0] ? [scopeOf(rest[0])] : mappedScopes(m, maps);
      if (values.repo && scopes.length !== 1) wrong("--repo goes with one service: npm run -s code -- index <service> --repo <checkout>.");
      if (!scopes.length) {
        out("No code: links yet, so there is nothing to index.");
        return 1;
      }
      for (const s of scopes) out(`code-map/${mapPath(s)}  ${writeMap(m, maps, s, values.repo ? checkout(s).sources().length : undefined) ? "written" : "up to date"}`);
      return 0;
    }
    case "route": {
      const scope = scopeOf(rest[0]);
      const files = values.repo ? checkout(scope).sources().length : undefined;
      out(routeText(scope, mapHeader(files === undefined && readMap(maps, scope) ? freshMap(m, maps, scope) : freshMap(m, maps, scope, files))));
      return 0;
    }
    default:
      return wrong(command ? `"${command}" is not a command.\n${USAGE}` : USAGE);
  }
}
const at = (p: { line: number } | null) => (p ? `:${p.line}` : "");
const order = (s: string) => ["broken", "unsure", "planned", "built"].indexOf(s);

/** Where a step or group sits in a file's `processes:`. */
function pathOf(source: string, id: string): (string | number)[] {
  const items = (parsed(source).processes ?? []) as { id?: string; group?: string; steps?: { id: string }[] }[];
  for (const [i, x] of items.entries()) {
    if (x.group ? (x.id ?? slug(x.group)) === id : x.id === id) return ["processes", i];
    const k = x.steps?.findIndex((s) => s.id === id) ?? -1;
    if (k >= 0) return ["processes", i, "steps", k];
  }
  throw new ScaffoldError(`Step "${id}" is not in the file.`);
}

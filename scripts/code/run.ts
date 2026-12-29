import path from "node:path";
import { parseArgs } from "node:util";
import { libraryOf, serviceOf } from "../../src/core/address";
import { mapFile, mapKey } from "../../src/core/code-map";
import { codeProblem, codeText, inRepo, parseCode, repoOf, repoText } from "../../src/core/code-ref";
import { find, findInText, isOwner, ownEntries, repoOfScope, targetOf, where, type Hit } from "../../src/core/code-search";
import { ArchitectureLoader } from "../../src/core/model/load";
import type { Library } from "../../src/core/model/types";
import { closest } from "../../src/core/text";
import { ScaffoldError } from "../scaffold/workspace";
import { Checkout } from "./checkout";
import { setLink } from "./links";
import { checkLink, verify } from "./verify";

export const USAGE = `Usage: npm run -s code -- <command>
  where <feature>#<step>                          the file and function of a step (also a feature, or a link copied from the app)
  find <text>                                     steps by file, symbol, error code or words
  find -                                          the same for a stack trace or log on stdin
  set <feature>#<step>[/<part>] | <service>#<layer> <path#symbol>… [--repo <checkout>] [--planned]   write the link into code-map/
  verify <service> --repo <checkout>              is every linked file and symbol still there, and do the patterns and the style hold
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
  const scopeFor = (owner: string): string => {
    const lib = libraryOf(owner);
    const service = serviceOf(owner);
    // A library inside a service is in the service's repo, unless it names its own.
    return lib && (!service || (m.entities[lib] as Library | undefined)?.repo) ? lib : service!;
  };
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
    return `${at.length ? at.join(" + ") : "no link yet"}  <- ${h.entry.address}  [${h.why}${h.line ? `, line ${h.line} in the text` : ""}]`;
  };

  switch (command) {
    case "where": {
      if (rest.length !== 1) wrong(`where takes one address: <platform>/<service>/<feature>#<step>.\n${USAGE}`);
      const r = where(m, rest[0]);
      if ("error" in r) return wrong(r.error);
      return say(r.hits, lineOf, `${r.address} has no code link, and neither has what it calls, its group or its feature. Next: your own search in the repo of ${scopeFor(r.address.split("#")[0])}, then npm run -s code -- set ${r.address} <path#symbol>`);
    }
    case "find": {
      if (!rest.length) wrong(`find needs text, or - to read a stack trace from stdin.\n${USAGE}`);
      const trace = rest[0] === "-";
      const hits = trace ? findInText(m, io.stdin()) : find(m, rest.join(" "));
      return say(hits, lineOf, trace ? "No linked file or symbol is named in this text. Next: code find <words or error code>, then your own search." : `Nothing matches "${rest.join(" ")}". Next: your own search, in that service's repo only.`);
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
        const checks = refs.map((r) => checkLink(checkout(scope), { ...entry, planned: false }, parseCode(r)));
        const missing = checks.filter((x) => x.state === "broken");
        if (missing.length && !values.planned) {
          out(`Not written: ${missing.map((x) => `${x.why}${x.found?.length ? ` (found ${x.found.join(", ")})` : ""}`).join("; ")}.${entry.planned ? " Add --planned if it is still to be written." : ""}`);
          return 1;
        }
        checked = checks.filter((x) => x.state === "unsure").map((x) => ` Make sure: ${x.why}.`).join("");
      } else if (!values.planned) checked = " Not checked against the code: give --repo to do that.";
      const file = setLink(io.root, mapFile(scope), mapKey(m, owner.address, part?.id), refs);
      out(`${address} -> ${refs.join(", ")}  (${path.join("architecture", file)}).${checked}`);
      return 0;
    }
    case "verify": {
      const scope = scopeOf(rest[0]);
      const c = checkout(scope);
      const { checks, unlinked, shape } = verify(m, scope, c);
      const bad = [...checks, ...shape].filter((x) => x.state === "broken");
      if (values.json) {
        out(JSON.stringify({ checks: checks.map((x) => ({ address: x.entry.address, code: codeText(x.ref), state: x.state, line: x.place?.line, why: x.why, found: x.found })), shape, unlinked: unlinked.map((e) => e.address) }));
        return bad.length ? 1 : 0;
      }
      const word = { broken: "broken", planned: "not built yet", unsure: "unsure", built: "built" } as const;
      const rows = checks.filter((x) => values.all || x.state !== "built").sort((a, b) => order(a.state) - order(b.state));
      const shown = values.all ? rows : rows.slice(0, 20);
      for (const x of shown) out(`${word[x.state]}  ${x.entry.address}  ${codeText(x.ref)}${x.place && x.state === "built" ? `  line ${x.place.line}` : ""}${x.why ? `  (${x.why}${x.found?.length ? `; now in ${x.found.join(", ")}?` : ""})` : ""}`);
      if (rows.length > shown.length) out(`+${rows.length - shown.length} more (--all)`);
      // A pattern or style that is broken is never cut off: it is the reason to run this.
      for (const x of shape.filter((x) => values.all || x.state !== "holds").sort((a, b) => order(a.state) - order(b.state))) out(`${x.state === "planned" ? word.planned : x.state}  ${x.address}  ${x.what}${x.why ? `  (${x.why})` : ""}`);
      const ok = checks.filter((x) => x.state === "built").length;
      const unsure = checks.filter((x) => x.state === "unsure").length;
      const broken = checks.filter((x) => x.state === "broken").length;
      const next = checks.find((x) => x.state === "planned");
      out(`${scope}: built ${ok} of ${checks.length} linked${unsure ? `, ${unsure} unsure` : ""}${broken ? `, ${broken} broken` : ""}${unlinked.length ? ` · ${unlinked.length} step(s) with no link${values.all ? `: ${unlinked.map((e) => e.address).join(", ")}` : " (--all lists them)"}` : ""}${next ? ` · next to build: ${next.entry.address}` : ""}`);
      if (shape.length) out(`${scope}: ${shape.filter((x) => x.state === "holds").length} of ${shape.length} patterns and styles hold`);
      return bad.length ? 1 : 0;
    }
    default:
      return wrong(command ? `"${command}" is not a command.\n${USAGE}` : USAGE);
  }
}
const order = (s: string) => ["broken", "unsure", "planned", "built", "holds"].indexOf(s);

import { answersOf } from "./context";
import { codeText, repoOf, repoText, type CodeRef } from "./code-ref";
import { libraryOf, withoutVersion, type Address } from "./address";
import { entryLine } from "./graph/info";
import type { Feature, FunctionEntity, Group, Library, Model, Service, Step } from "./model/types";
import { closest, slug } from "./text";

/**
 * Finding code from the diagram and the diagram from code, by plain matching: no language is parsed, no model
 * is asked, and the same question gives the same answer. Pure: text and file lists come from scripts/code/.
 */

/** A thing on the diagram that can carry `code:`. A step or group is `<feature>#<id>`. */
export interface Entry {
  kind: "feature" | "group" | "step" | "function";
  address: string;
  /** The feature or function it belongs to. */
  owner: Address;
  label: string;
  code: CodeRef[];
  /** Designed, not built yet: a draft feature, or a function only drafts use. A missing file is then expected. */
  planned: boolean;
}

export const isOwner = (e: { kind: string }): e is Service | Library => e.kind === "service" || e.kind === "library";

/** Everything of a service, library or platform (or all) that can be linked, in a fixed order. Archived lines are left out. */
export function entriesOf(m: Model, scope?: Address): Entry[] {
  const inside = (a: Address) => !scope || a === scope || a.startsWith(`${scope}/`);
  const isDraft = (a: Address) => (m.entities[a] as Feature | undefined)?.status === "draft";
  const out: Entry[] = [];
  const body = (e: Feature | FunctionEntity, planned: boolean) => {
    for (const st of e.steps) out.push({ kind: "step", address: `${e.address}#${st.id}`, owner: e.address, label: st.label, code: st.code ?? [], planned });
    for (const g of e.groups) out.push({ kind: "group", address: `${e.address}#${g.id}`, owner: e.address, label: g.title, code: g.code ?? [], planned });
  };
  const all = Object.values(m.entities).filter((e) => inside(e.address)).sort((a, b) => (a.address < b.address ? -1 : 1));
  for (const e of all) {
    if (e.kind === "feature" && e.status !== "archived") {
      const planned = e.status === "draft";
      out.push({ kind: "feature", address: e.address, owner: e.address, label: e.name, code: e.code ?? [], planned });
      body(e, planned);
    }
    if (e.kind === "function") {
      const planned = e.usedBy.length > 0 && e.usedBy.every((u) => isDraft(u.from));
      out.push({ kind: "function", address: e.address, owner: e.address, label: e.name, code: e.code ?? [], planned });
      body(e, planned);
    }
  }
  return out;
}

export interface Hit {
  entry: Entry;
  /** Why it is the answer: "step", "calls it", "its group", or the words that matched. */
  why: string;
  score: number;
  /** A line the pasted text names: from a stack trace, so it is the line of that build. */
  line?: number;
  /** Only this link of the entry matched. */
  ref?: CodeRef;
}

/** What a person may write for a step: an address with #, a link copied from the app, or a step number. */
export function targetOf(m: Model, text: string): { owner: Feature | FunctionEntity; part?: Step | Group } | { error: string } {
  const url = /\/platform\/([^/]+)\/service\/([^/]+)\/(feature|function)\/([^/#?]+)(?:#(.*))?$/.exec(decodeSafe(text));
  const plain = url ? `${url[1]}/${url[2]}/${url[3] === "function" ? "fn/" : ""}${url[4]}${url[5] ? `#${url[5]}` : ""}` : text;
  const [address, ...rest] = plain.split("#");
  const id = rest.join("#").replace(/^(?:process:|group:steps-|call:([^:]+):.*$)/, (_, step?: string) => step ?? "");
  const known = Object.values(m.entities).filter((e): e is Feature | FunctionEntity => e.kind === "feature" || e.kind === "function");
  // `…@v2` of the line its service loads is the bare address.
  const owner = known.find((e) => e.address === address) ?? known.find((e) => e.address === withoutVersion(address) && e.kind === "feature" && address.endsWith(`@v${e.major}`));
  if (!owner) {
    const guess = closest(address, known.map((e) => e.address)) ?? known.find((e) => e.address.split("/").pop() === address)?.address;
    return { error: `${address || "Nothing"} is not a feature or function.${guess ? ` Did you mean ${guess}?` : " Write <platform>/<service>/<feature>#<step>."}` };
  }
  if (!id) return { owner };
  const nodes: (Step | Group)[] = [...owner.steps, ...owner.groups];
  const part = nodes.find((x) => x.id === id) ?? owner.steps.find((x) => x.number === id) ?? nodes.find((x) => slug("label" in x ? x.label : x.title) === slug(id));
  if (part) return { owner, part };
  const guess = closest(id, nodes.map((x) => x.id));
  return { error: `${owner.address} has no step or group "${id}".${guess ? ` Did you mean ${guess}?` : ""} It has: ${owner.steps.map((x) => x.id).join(", ")}.` };
}
const decodeSafe = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * The code of a step. With no link of its own: the functions it calls, then its group, then the feature.
 * `why` says which, so nobody takes the feature's file for the step's.
 */
export function where(m: Model, target: string): { hits: Hit[]; address: string } | { error: string } {
  const t = targetOf(m, target);
  if ("error" in t) return t;
  const { owner, part } = t;
  const all = entriesOf(m);
  const entry = (address: string) => all.find((e) => e.address === address);
  const address = part ? `${owner.address}#${part.id}` : owner.address;
  const hit = (a: string, why: string): Hit[] => {
    const e = entry(a);
    return e?.code.length ? [{ entry: e, why, score: 100 }] : [];
  };
  if (!part) {
    const own = hit(address, owner.kind);
    return { address, hits: own.length ? own : owner.steps.flatMap((st) => hit(`${address}#${st.id}`, "one of its steps")) };
  }
  const isStep = "calls" in part;
  const tries: (() => Hit[])[] = [
    () => hit(address, isStep ? "step" : "group"),
    () => (isStep ? part.calls.flatMap((c) => (c.to && m.entities[c.to]?.kind === "function" ? hit(c.to, "a function it calls") : [])) : part.steps.flatMap((id) => hit(`${owner.address}#${id}`, "one of its steps"))),
    () => (isStep && part.group ? hit(`${owner.address}#${part.group}`, "its group, not the step itself") : []),
    () => hit(owner.address, `the ${owner.kind}, not the step itself`),
  ];
  for (const t of tries) {
    const hits = t();
    if (hits.length) return { address, hits };
  }
  return { address, hits: [] };
}

// ---- Words ----

const STOP = new Set("a an and are as at be by for from get has id in into is it its no not of on or out set that the this to use when with new does do of if then else ok".split(" "));
/** Lower-case words of a name or a sentence, camelCase and snake_case split, plural s dropped. */
export function wordsOf(text: string): string[] {
  return text
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .filter((w) => w.length > 1 && !STOP.has(w));
}

/** The names in a symbol, outermost first: `(*Repo).Search` → [Repo, Search]. */
export const namesOf = (symbol: string): string[] => symbol.replace(/\([^()]*,[^()]*\)|\(\)|<[^<>]*>/g, "").split(/[^\p{L}\p{N}_$!?-]+/u).filter(Boolean);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const whole = (name: string, flags = "u") => new RegExp(`(?<![\\p{L}\\p{N}_$])${escape(name)}(?![\\p{L}\\p{N}_$])`, flags);

/**
 * Steps that match a path, a symbol, an error code or words. Exact names first, then the share of the words
 * that match; the words of a link and a label count for more than those of a rule.
 */
export function find(m: Model, query: string): Hit[] {
  const q = query.trim();
  const lower = q.toLowerCase();
  const words = [...new Set(wordsOf(q))];
  const codes = q.match(/\b[45]\d\d\b/g) ?? [];
  const byAddress = new Map(entriesOf(m).map((e) => [e.address, e]));
  const hits: Hit[] = [];
  for (const e of byAddress.values()) {
    const owner = m.entities[e.owner] as Feature | FunctionEntity;
    const id = e.address.split("#")[1];
    const st = e.kind === "step" ? owner.steps.find((s) => s.id === id)! : undefined;
    let best: Hit | null = null;
    const offer = (score: number, why: string, ref?: CodeRef) => {
      if (!best || score > best.score) best = { entry: e, why, score, ref };
    };
    for (const c of e.code) {
      const text = codeText(c).toLowerCase();
      const path = c.path.toLowerCase();
      if (text === lower || c.symbol?.toLowerCase() === lower || path === lower || path.endsWith(`/${lower}`) || lower.endsWith(`/${path}`)) offer(100, "source", c);
      else if (c.symbol && !/\s/.test(q) && namesOf(c.symbol).some((n) => n.toLowerCase() === lower)) offer(95, "source", c);
      else if (lower.length > 2 && text.includes(lower)) offer(80, "source", c);
    }
    if (id === lower || e.address.toLowerCase() === lower) offer(90, "id");
    if (e.label.toLowerCase() === lower) offer(90, "label");
    if (st) for (const code of codes) if (answersOf(st).has(code)) offer(70, `answers ${code}`);
    if (e.kind === "feature")
      for (const code of codes) {
        const err = (owner as Feature).errors.find(([c]) => c === code);
        if (err) offer(50, `contract: ${code} ${err[1]}`);
      }
    if (words.length) {
      const strong = new Set(wordsOf([e.label, id ?? "", ...e.code.map(codeText)].join(" ")));
      const weak = new Set(
        wordsOf(
          (st ? [st.does, ...st.rules, ...st.calls.flatMap((c) => [c.ref, c.sends, c.gets, c.to ? m.entities[c.to]?.name : ""])]
            : e.kind === "feature" ? [(owner as Feature).summary, entryLine((owner as Feature).entry), ...(owner as Feature).errors.map((x) => x[1])]
            : e.kind === "function" ? [(owner as FunctionEntity).description] : []).filter(Boolean).join(" "),
        ),
      );
      const context = new Set(wordsOf(owner.name + " " + owner.address));
      const got = words.filter((w) => strong.has(w) || weak.has(w));
      const near = words.filter((w) => !got.includes(w) && context.has(w));
      const share = (got.reduce((n, w) => n + (strong.has(w) ? 1 : 0.7), 0) + near.length * 0.5) / words.length;
      if (got.length && share >= 0.5) offer(Math.round(share * 65), `words: ${[...got, ...near].join(", ")}`);
    }
    if (best) hits.push(best);
  }
  // Once a name matched exactly, steps that only share a word with it are noise.
  const exact = hits.some((h) => h.score >= 80);
  return ranked(exact ? hits.filter((h) => h.score >= 70) : hits);
}
/** Best first. Equal scores: linked before unlinked, a step before what holds it, then by address. */
const KIND_ORDER = { step: 0, function: 1, group: 2, feature: 3 };
function ranked(hits: Hit[]): Hit[] {
  return hits.sort((a, b) => b.score - a.score || Number(!!b.entry.code.length) - Number(!!a.entry.code.length) || KIND_ORDER[a.entry.kind] - KIND_ORDER[b.entry.kind] || (a.entry.address < b.entry.address ? -1 : 1));
}

/** Endings that a build turns into each other, so a trace of `dist/find/repository.js` finds `find/repository.ts`. */
const COMPILED = /\.(?:[cm]?[jt]sx?)$/;

/**
 * Steps named in a stack trace or log. It looks for each linked file and symbol in the text instead of parsing
 * the trace, so any language's format works. A longer piece of the path is a better match than a file name.
 */
export function findInText(m: Model, text: string): Hit[] {
  const lines = text.replace(/\\/g, "/").split(/\r?\n/);
  const hits: (Hit & { at: number })[] = [];
  for (const e of entriesOf(m)) {
    let best: (Hit & { at: number }) | null = null;
    for (const c of e.code) {
      const seg = c.path.split("/");
      const last = seg[seg.length - 1];
      const stem = COMPILED.test(last) ? last.replace(COMPILED, "") : null;
      const file = stem ? new RegExp(`(?<![\\p{L}\\p{N}_-])${escape(stem)}\\.[cm]?[jt]sx?(?![\\p{L}\\p{N}_-])`, "u") : new RegExp(`(?<![\\p{L}\\p{N}_-])${escape(last)}(?![\\p{L}\\p{N}_-])`, "u");
      const names = c.symbol ? namesOf(c.symbol) : [];
      const symbol = names.length ? whole(names[names.length - 1]) : null;
      lines.forEach((l, at) => {
        const f = file.exec(l);
        const named = symbol ? [l, lines[at - 1] ?? "", lines[at + 1] ?? ""].findIndex((x) => symbol.test(x)) : -1;
        let score = 0;
        if (f) {
          // How many folders of the link's path come right before the file name, read backwards.
          const before = l.slice(0, f.index).split("/").slice(0, -1);
          let folders = 0;
          while (folders < seg.length - 1 && before[before.length - 1 - folders]?.replace(/^.*[\s("'[]/, "") === seg[seg.length - 2 - folders]) folders++;
          const share = seg.length > 1 ? folders / (seg.length - 1) : 1;
          score = 40 + Math.round(30 * share) + (named === 0 ? 30 : named > 0 ? 25 : 0);
          // A common file name alone (index.ts, main.go) says nothing without a folder or its function.
          if (!folders && named < 0 && seg.length > 1 && /^(?:index|main|mod|init|__init__|utils?|helpers?|app)\./.test(last)) score = 0;
        } else if (named === 0 && names.length > 1 && whole(names[names.length - 2]).test(l)) score = 60;
        if (!score || (best && best.score >= score)) return;
        const line = f ? /^[^\p{L}\p{N}]{0,3}(?:,? ?line )?(\d+)/u.exec(l.slice(f.index + f[0].length))?.[1] : undefined;
        best = { entry: e, why: f ? (named >= 0 ? "file and symbol in the text" : "file in the text") : "symbol in the text", score, ref: c, at, ...(line ? { line: Number(line) } : {}) };
      });
    }
    if (best) hits.push(best);
  }
  const top = Math.max(0, ...hits.map((h) => h.score));
  // A bare file name is noise next to a match with its function.
  return hits.filter((h) => h.score >= top - 45).sort((a, b) => b.score - a.score || a.at - b.at || (a.entry.address < b.entry.address ? -1 : 1));
}

// ---- Reading a file's text ----

export interface Place {
  line: number;
  /** False when the line only looks like a use of the name, or can't be told. */
  declared: boolean;
}
const DECLARES = /(?<![\p{L}\p{N}_$.])(?:function|def|defp|defmodule|func|fun|fn|class|interface|struct|enum|trait|type|record|object|module|namespace|impl|const|let|var|val|sub|procedure|table|view|trigger|macro|protocol|extension|actor|public|private|protected|internal|static|async|export|override|abstract|final|virtual|suspend|pub)(?![\p{L}\p{N}_$])/iu;
const NOT_DECLARATION = /^\s*(?:return|await|throw|new|if|else|for|while|switch|case|import|from|require|using|include|raise|yield|assert|go|defer|delete|typeof|echo|print)\b/;
const COMMENT = /^\s*(?:\/\/|\/\*|\*|#(?!\[)|--|;;|%)/;

/** Whether `name` at `at` in this line looks declared there, in any of the usual ways languages do it. */
function declares(lines: string[], i: number, at: number, name: string): boolean {
  const l = lines[i];
  if (COMMENT.test(l) || NOT_DECLARATION.test(l)) return false;
  // A Go receiver and pub(crate) sit between the keyword and the name.
  const before = l.slice(0, at).replace(/\bfunc\s*\([^)]*\)/, "func ").replace(/\bpub\s*\([^)]*\)/, "pub ");
  const after = l.slice(at + name.length);
  if (/[={]|=>/.test(before.replace(/<[^>]*>/g, "")) || (before.match(/\(/g)?.length ?? 0) > (before.match(/\)/g)?.length ?? 0) || /["'`]/.test(before)) return false;
  if (DECLARES.test(before)) return true;
  if (/^\s*$/.test(before) && /^\s*[:=]\s*(?:async\b\s*)?(?:function\b|\([^)]*\)[^=]*=>|[\w$]+\s*=>)/.test(after)) return true;
  if (before === "" && /^\s*(?::[^=]+)?=(?!=)/.test(after)) return true;
  // A method or a C-style function: name(…) and then a body, over a few lines when the parameters wrap.
  if (!/^[\s\p{L}\p{N}_$<>[\],.?*&:~@]*$/u.test(before) || (/\S/.test(before) && !/[\s*&:]$/.test(before)) || !/^\s*(?:<[^()]*>)?\s*\(/.test(after)) return false;
  let depth = 0;
  const text = [after, ...lines.slice(i + 1, i + 12)].join("\n");
  for (let k = text.indexOf("("); k < text.length; k++) {
    if (text[k] === "(") depth++;
    if (text[k] === ")" && --depth === 0) return /^[^;{}=)]*\{/.test(text.slice(k + 1)) && !/^\s*[,)]/.test(text.slice(k + 1));
  }
  return false;
}

/** Where a symbol is in a file, or null. Prefers its declaration after its container's (`Repo.search`). */
export function locate(text: string, symbol: string): Place | null {
  const names = namesOf(symbol);
  const name = names[names.length - 1];
  if (!name) return null;
  const lines = text.split(/\r?\n/);
  const places = (n: string): Place[] => {
    const re = whole(n, "gu");
    return lines.flatMap((l, i) => {
      const found = [...l.matchAll(re)];
      return found.length ? [{ line: i + 1, declared: found.some((x) => declares(lines, i, x.index, n)) }] : [];
    });
  };
  const all = places(name);
  if (!all.length) return null;
  const declared = all.filter((p) => p.declared);
  const outer = names.length > 1 ? names[names.length - 2] : null;
  if (outer) {
    const box = places(outer);
    const same = declared.find((p) => box.some((b) => b.line === p.line));
    const start = box.find((b) => b.declared)?.line;
    const inside = start === undefined ? undefined : declared.find((p) => p.line > start);
    if (same || inside) return same ?? inside!;
  }
  return declared[0] ?? all[0];
}

/** Whether a file still holds the symbol: its name, and its container unless that is the file itself. */
export function holds(path: string, text: string, symbol: string | undefined): boolean {
  if (!symbol) return true;
  if (!locate(text, symbol)) return false;
  const names = namesOf(symbol);
  const outer = names[names.length - 2];
  return !outer || whole(outer).test(text) || new RegExp(escape(outer), "i").test(path);
}

/** Names a file declares, in order. Used to suggest links, so a miss costs a suggestion and nothing else. */
export function declared(text: string): Set<string> {
  const out = new Set<string>();
  const lines = text.split(/\r?\n/);
  lines.forEach((l, i) => {
    if (l.length > 400) return;
    const names = [...l.matchAll(/[\p{L}_$][\p{L}\p{N}_$]*/gu)].filter((x) => x[0].length > 2 && !DECLARES.test(x[0]) && declares(lines, i, x.index, x[0]));
    // `Task<List<X>> Search(`: the name is the one before the parameters, not its type.
    const name = names.find((x) => /^\s*(?:<[^()]*>)?\s*\(/.test(l.slice(x.index + x[0].length))) ?? names[0];
    if (name) out.add(name[0]);
  });
  return out;
}

// ---- Suggestions for steps with no link ----

export interface SourceFile {
  path: string;
  symbols: string[];
}
export interface Suggestion {
  entry: Entry;
  ref: CodeRef;
  /** 0–100. */
  score: number;
  words: string[];
}

/** Words that say what a step is about, each with a weight: its own name first, then what it calls and its entry. */
function describe(m: Model, e: Entry): Map<string, number> {
  const owner = m.entities[e.owner] as Feature | FunctionEntity;
  const id = e.address.split("#")[1];
  const st = e.kind === "step" ? owner.steps.find((s) => s.id === id) : undefined;
  const weights = new Map<string, number>();
  const add = (text: string | undefined, w: number) => {
    for (const x of wordsOf(text ?? "")) weights.set(x, Math.max(weights.get(x) ?? 0, w));
  };
  add(owner.id, 1);
  if (owner.kind === "feature") add([owner.entry.ref, owner.entry.label].join(" "), 0.7);
  add(e.label, 3);
  add(id, 3);
  if (st) {
    for (const c of st.calls) add(c.to ? m.entities[c.to]?.id : c.ref, 1);
    add([...(st.in.names ?? []), ...(st.out.names ?? [])].join(" "), 1);
  }
  return weights;
}

/**
 * Likely code for entries with no link: words they share with a file's path and the names it declares, where a
 * word few files have counts for more. The caller shows them; nothing writes them without a person.
 */
export function suggest(m: Model, entries: Entry[], files: SourceFile[], top = 3): Suggestion[] {
  const bags = files.map((f) => ({ f, path: new Set(wordsOf(f.path)), symbols: f.symbols.map((s) => ({ s, words: new Set(wordsOf(s)) })) }));
  const seen = new Map<string, number>();
  for (const b of bags) for (const w of new Set([...b.path, ...b.symbols.flatMap((s) => [...s.words])])) seen.set(w, (seen.get(w) ?? 0) + 1);
  const rare = (w: string) => Math.log(1 + files.length / (seen.get(w) ?? files.length));
  return entries.flatMap((e) => {
    const want = describe(m, e);
    const own = new Set([...want].filter(([, w]) => w >= 3).map(([w]) => w));
    // Words no file has can't be matched by any candidate, but still make the match less sure.
    const total = [...want].reduce((n, [w, x]) => n + x * (seen.has(w) ? rare(w) : 0.5), 0) || 1;
    const out: Suggestion[] = [];
    for (const b of bags) {
      const inPath = [...want].filter(([w]) => b.path.has(w));
      let best: Suggestion | null = null;
      for (const s of [...b.symbols, { s: undefined, words: new Set<string>() }]) {
        const got = new Map(inPath);
        for (const [w, x] of want) if (s.words.has(w)) got.set(w, x);
        const matched = [...got.keys()];
        if (!matched.some((w) => own.has(w))) continue;
        const extra = s.s ? [...s.words].filter((w) => !want.has(w)).length * 0.03 : 0.1;
        const score = Math.round(100 * Math.max(0, [...got].reduce((n, [w, x]) => n + x * rare(w), 0) / total - extra));
        if (!best || score > best.score) best = { entry: e, ref: { path: b.f.path, ...(s.s ? { symbol: s.s } : {}) }, score, words: matched };
      }
      if (best && best.score >= 25) out.push(best);
    }
    return out.sort((a, b) => b.score - a.score || (codeText(a.ref) < codeText(b.ref) ? -1 : 1)).slice(0, top);
  });
}

// ---- The reference file ----

/** Up to this many source files, one grep for an exact name is as cheap as the map. */
export const SMALL = 200;
export type Size = "small" | "large" | "unknown";
export const sizeOf = (files: number | null): Size => (files === null ? "unknown" : files <= SMALL ? "small" : "large");

export interface MapFile {
  scope: Address;
  repo: string | null;
  files: number | null;
  linked: number;
  steps: number;
}
const cell = (s: string) => s.replace(/\s+/g, " ").trim();

/** Where a service's or library's reference file is, under code-map/. */
export const mapPath = (scope: Address) => `${scope.replace(/^lib\//, "libraries/")}.tsv`;

/** The entries whose links start from this scope's own repo: a library inside a service may have its own. */
export function ownEntries(m: Model, scope: Address): Entry[] {
  const mine = m.entities[scope];
  return entriesOf(m, scope).filter((e) => {
    const lib = libraryOf(e.owner);
    return !lib || lib === mine?.address || !(m.entities[lib] as Library | undefined)?.repo;
  });
}
export function repoOfScope(m: Model, scope: Address) {
  const e = entriesOf(m, scope)[0];
  return repoOf(m.entities, e?.owner ?? `${scope}/x`);
}

/**
 * The reference file: every step of a service and where it is written, one per line, so any tool can grep it.
 * No dates and no line numbers: it changes only when the design or a link does.
 */
export function mapText(m: Model, scope: Address, files: number | null): string {
  const entries = ownEntries(m, scope);
  const steps = entries.filter((e) => e.kind === "step");
  const linked = steps.filter((e) => e.code.length).length;
  const size = sizeOf(files);
  const repo = repoOfScope(m, scope);
  const head = [scope, `repo=${repo ? repoText(repo) : "none"}`, `files=${files ?? "unknown"}`, `size=${size}`, `linked=${linked}/${steps.length}`].join("  ");
  const rows = entries.filter((e) => e.kind === "step" || e.code.length).flatMap((e) =>
    (e.code.length ? e.code : [null]).map((c) => [e.kind, e.address, c?.path ?? "", c?.symbol ?? "", e.label, e.planned ? "planned" : ""].map(cell).join("\t").replace(/\t+$/, "")),
  );
  return [`# ${head}`, "# kind\taddress\tpath (from repo=)\tsymbol\tlabel\tplanned · written by: npm run code -- index", ...rows, ""].join("\n");
}

/** Reads back the header of a reference file. */
export function mapHeader(text: string): { files: number | null; linked: number; steps: number } {
  const get = (k: string) => new RegExp(`  ${k}=(\\S+)`).exec(text.split("\n")[0])?.[1];
  const [linked, steps] = (get("linked") ?? "0/0").split("/").map(Number);
  const files = Number(get("files"));
  return { files: Number.isFinite(files) ? files : null, linked, steps };
}

/** Which search to use, in one line: the script measures, so nobody has to judge how big a project is. */
export function routeText(scope: Address, h: { files: number | null; linked: number; steps: number }): string {
  const size = sizeOf(h.files);
  return [
    `${scope}  size=${size}${h.files === null ? "" : ` (${h.files} files)`}  linked=${h.linked}/${h.steps}`,
    `exact name: ${size === "small" ? "grep the repo" : "code find, then grep"}`,
    h.linked ? "step, trace or error code: code where / code find" : "no step is linked yet",
    ...(h.linked < h.steps ? ["unlinked step: code suggest"] : []),
    "nothing found: your own search, in this repo only, then code set",
  ].join(" | ");
}

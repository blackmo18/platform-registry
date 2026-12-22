import { libraryOf, platformOf, serviceOf, type Address } from "./address";
import type { Model } from "./model/types";

/**
 * `code:` links: where a step, group, feature or function is written. A link is `path#symbol`. The path is
 * relative to the folder `repo:` names, and the symbol is whatever the language calls it, so nothing here
 * knows any language. Pure: reading a checkout is scripts/code/.
 */
export interface CodeRef {
  path: string;
  /** Free text after the first `#`: `StudentRepository.search`, `(*Repo).Search`, `Repo::search`. */
  symbol?: string;
}

/** What is wrong with a `code:` value, with how to write it, or null. */
export function codeProblem(text: string): string | null {
  const at = text.indexOf("#");
  const path = at < 0 ? text : text.slice(0, at);
  const symbol = at < 0 ? null : text.slice(at + 1);
  if (/[\t\r\n]/.test(text) || text !== text.trim()) return "must be one line with no space around it: path/to/file#symbol";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return "must be a path in the service's repo, not a URL: src/find/repository.ts#search (the repo itself goes in repo:)";
  if (!path) return "must start with a file path: src/find/repository.ts#search";
  if (path.includes("\\")) return "must use forward slashes: src/find/repository.ts#search";
  if (/^(?:\/|~|[A-Za-z]:)/.test(path)) return "must be a path relative to the folder repo: names, not an absolute path";
  if (path.split("/").some((s) => s === ".." || s === "." || s === "")) return "must be a plain relative path, without ./, .. or //: src/find/repository.ts#search";
  if (/:\d+(?::\d+)?$/.test(path) || (symbol !== null && /^(?:L?\d+(?:-L?\d+)?|.*:\d+)$/.test(symbol))) return "must not name a line: lines move with every edit. Name the function instead: src/find/repository.ts#search";
  if (symbol !== null && !symbol.trim()) return "has nothing after #: write the function or class there, or leave out the #";
  return null;
}

export function parseCode(text: string): CodeRef {
  const at = text.indexOf("#");
  return at < 0 ? { path: text } : { path: text.slice(0, at), symbol: text.slice(at + 1) };
}
export const parseCodes = (value: string | string[] | undefined): CodeRef[] | undefined =>
  value === undefined ? undefined : (Array.isArray(value) ? value : [value]).map(parseCode);
export const codeText = (c: CodeRef) => (c.symbol ? `${c.path}#${c.symbol}` : c.path);

export interface Repo {
  host: string;
  /** `owner/name`, or `group/subgroup/name` when written with `//` before the folder. */
  name: string;
  /** The folder inside the repo the paths start from; "" for the whole repo. */
  folder: string;
}

/**
 * `repo:` as `host/owner/name[/folder]`, with or without https:// and .git. For a repo in nested groups,
 * mark where the folder starts with a double slash: gitlab.com/group/sub/name//folder. Null for free text.
 */
export function parseRepo(text: string | undefined): Repo | null {
  if (!text || /\s/.test(text)) return null;
  const clean = text.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const [left, ...rest] = clean.split("//");
  const seg = left.split("/");
  if (!/^[\w-]+(?:\.[\w-]+)+(?::\d+)?$/.test(seg[0]) || seg.length < 3 || seg.some((s) => !s || s === "..")) return null;
  const cut = rest.length ? seg.length : 3;
  const folder = [...seg.slice(cut), ...rest.join("/").split("/")].filter(Boolean);
  if (folder.includes("..")) return null;
  return { host: seg[0].toLowerCase(), name: seg.slice(1, cut).join("/").replace(/\.git$/, ""), folder: folder.join("/") };
}
export const repoText = (r: Repo) => [r.host, r.name, r.folder].filter(Boolean).join("/");

/** The path from the root of the repo: the folder in `repo:`, then the link's path. */
export const inRepo = (r: Repo | null, c: CodeRef) => (r?.folder ? `${r.folder}/${c.path}` : c.path);

/** A page that shows the file, on hosts whose URLs are known. Others get none: the path is shown to copy. */
export function browseUrl(r: Repo | null, c: CodeRef): string | undefined {
  if (!r) return undefined;
  const file = inRepo(r, c).split("/").map(encodeURIComponent).join("/");
  const base = `https://${r.host}/${r.name}`;
  if (/^github\./.test(r.host)) return `${base}/blob/HEAD/${file}`;
  if (/^gitlab\./.test(r.host)) return `${base}/-/blob/HEAD/${file}`;
  if (r.host === "bitbucket.org") return `${base}/src/HEAD/${file}`;
  return undefined;
}

/**
 * The repo an entity's `code:` paths are in: its library's, else its service's, else its platform's. The
 * nearest one written wins, even when it is free text ("Owned elsewhere"): the code isn't in the outer repo then.
 */
export function repoOf(entities: Model["entities"], address: Address): Repo | null {
  for (const a of [libraryOf(address), serviceOf(address), platformOf(address)]) {
    const repo = a ? (entities[a] as { repo?: string } | undefined)?.repo : undefined;
    if (repo) return parseRepo(repo);
  }
  return null;
}

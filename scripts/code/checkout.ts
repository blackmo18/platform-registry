import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import fg from "fast-glob";
import { declared, locate, namesOf, type Place, type SourceFile } from "../../src/core/code-search";
import { ScaffoldError } from "../scaffold/workspace";

const MAX_BYTES = 1_000_000;
/** Skipped where there is no git to say what is ignored. */
const IGNORED = ["**/node_modules/**", "**/.git/**", "**/vendor/**", "**/dist/**", "**/build/**", "**/target/**", "**/out/**", "**/bin/**", "**/obj/**", "**/.venv/**", "**/venv/**", "**/__pycache__/**", "**/.next/**", "**/coverage/**"];
/** Text that isn't code: left out of the count and of suggestions, still readable when a link names it. */
const NOT_SOURCE = /(?:^|\/)(?:LICENSE|NOTICE|AUTHORS|CHANGELOG|README|Makefile|Dockerfile)[^/]*$|\.(?:md|mdx|rst|txt|adoc|json|jsonc|json5|ya?ml|toml|ini|cfg|conf|properties|lock|sum|mod|xml|svg|html?|css|scss|less|csv|tsv|snap|map|min\.js|pem|crt|env|editorconfig|gitignore|gitattributes|po|pot)$|(?:^|\/)\.[^/]+$/i;
const TEST = /(?:^|\/)(?:tests?|specs?|__tests__|testdata|fixtures|examples?|docs?|benchmarks?)\/|[._-](?:test|spec)s?\.[^/]+$|_test\.[^/]+$|(?:^|\/)test_[^/]+$|Tests?\.[A-Za-z]+$/;

let ctags: boolean | undefined;
/** Universal Ctags, if this machine has it. Never needed: a plain text match stands in for it. */
export function hasCtags(): boolean {
  if (process.env.CODE_NO_CTAGS) return false;
  return (ctags ??= /Universal Ctags/.test(spawnSync("ctags", ["--options=NONE", "--version"], { encoding: "utf8" }).stdout ?? ""));
}
interface Tag {
  name: string;
  line: number;
  scope: string;
}

/**
 * A service's code in a local checkout: the folder its `repo:` names, inside the checkout's root. Reads only,
 * and never outside that root, links included.
 */
export class Checkout {
  readonly base: string;
  private readonly root: string;
  private list: string[] | null = null;
  private readonly texts = new Map<string, string | null>();

  constructor(root: string, readonly folder: string) {
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new ScaffoldError(`--repo ${root} is not a folder. Give the root of the checkout.`);
    this.root = realpathSync(root);
    this.base = path.join(this.root, folder);
    if (!existsSync(this.base)) throw new ScaffoldError(`${root} has no ${folder}/, which repo: names. --repo is the root of the checkout, not the service's folder.`);
    if (!this.inside(this.base)) throw new ScaffoldError(`${folder}/ leads outside ${root}, so it is not read.`);
  }

  private inside(file: string): boolean {
    const real = realpathSync(file);
    return real === this.root || real.startsWith(this.root + path.sep);
  }

  /** Every text file's path, from the service's folder; what git ignores is left out. */
  files(): string[] {
    if (this.list) return this.list;
    let found: string[];
    try {
      // The repo's own config may name programs to run (fsmonitor): switched off, this only lists.
      found = execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-C", this.base, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
      if (!found.length) throw new Error("not tracked");
    } catch {
      found = fg.sync("**/*", { cwd: this.base, dot: true, onlyFiles: true, followSymbolicLinks: false, ignore: IGNORED });
    }
    return (this.list = [...new Set(found)].filter((f) => {
      const s = lstatSync(path.join(this.base, f), { throwIfNoEntry: false });
      return !!s?.isFile() && s.size <= MAX_BYTES;
    }).sort());
  }

  /** Files that look like code, tests included: what "how big is it" counts. */
  sources(): string[] {
    return this.files().filter((f) => !NOT_SOURCE.test(f));
  }

  /** A file's text, or null when it is missing, outside the checkout, too large or not text. */
  read(rel: string): string | null {
    if (!this.texts.has(rel)) this.texts.set(rel, this.load(rel));
    return this.texts.get(rel)!;
  }
  private load(rel: string): string | null {
    const file = path.join(this.base, rel);
    if (!existsSync(file) || !this.inside(file)) return null;
    const s = statSync(file);
    if (!s.isFile() || s.size > MAX_BYTES) return null;
    const data = readFileSync(file);
    return data.subarray(0, 8000).includes(0) ? null : data.toString("utf8");
  }

  /** The line a symbol is on now. Ctags knows declarations best; without it, or when it has none, the text match. */
  place(rel: string, symbol: string): Place | null {
    const text = this.read(rel);
    if (text === null) return null;
    if (hasCtags()) {
      const names = namesOf(symbol);
      const name = names[names.length - 1];
      const outer = names[names.length - 2];
      const same = this.tags([rel]).get(rel)?.filter((t) => t.name === name) ?? [];
      const hit = (outer && same.find((t) => t.scope.split(/[^\p{L}\p{N}_$]+/u).includes(outer))) || (outer && same.length > 1 ? undefined : same[0]);
      if (hit) return { line: hit.line, declared: true };
    }
    return locate(text, symbol);
  }

  /** Every code file with the names it declares, tests left out: what suggestions are picked from. */
  withSymbols(): SourceFile[] {
    const files = this.sources().filter((f) => !TEST.test(f));
    const tags = hasCtags() ? this.tags(files) : null;
    return files.map((f) => ({ path: f, symbols: tags?.get(f) ? [...new Set(tags.get(f)!.map((t) => t.name))] : [...declared(this.read(f) ?? "")] }));
  }

  private tags(files: string[]): Map<string, Tag[]> {
    // --options=NONE: a checkout's own .ctags.d is not read.
    const r = spawnSync("ctags", ["--options=NONE", "--links=no", "-x", "--_xformat=%N\t%n\t%F\t%s", "-L", "-"], { cwd: this.base, input: files.map((f) => `./${f}`).join("\n"), encoding: "utf8", maxBuffer: 1 << 28 });
    const out = new Map<string, Tag[]>();
    for (const l of (r.stdout ?? "").split("\n")) {
      const [name, line, file, scope] = l.split("\t");
      if (!file) continue;
      const rel = file.replace(/^\.\//, "");
      out.set(rel, [...(out.get(rel) ?? []), { name, line: Number(line), scope: scope ?? "" }]);
    }
    return out;
  }
}

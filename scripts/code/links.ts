import fg from "fast-glob";
import { stringify } from "yaml";
import { MAP_DIR } from "../../src/core/code-map";
import { Workspace } from "../scaffold/workspace";
import { parsed, setKey } from "../scaffold/yaml";

const HEADER = "# Where the design is written in code. <address>: path#symbol, from the folder repo: names.\n# Write links with: npm run -s code -- set <feature>#<step> <path#symbol>\n\n";
const mapFiles = (ws: Workspace) => fg.sync(`${MAP_DIR}/**/*.{yaml,yml}`, { cwd: ws.root }).sort();
const ownerOf = (key: string) => key.split("#")[0];

function put(text: string, key: string, refs: string[]): string {
  const value = (refs.length === 1 ? stringify(refs[0], { lineWidth: 0 }) : stringify(refs, { collectionStyle: "flow", lineWidth: 0 })).trim();
  const keys = Object.keys(parsed(text));
  const near = keys.filter((k) => ownerOf(k) === ownerOf(key));
  if (keys.includes(key) || near.length) return setKey(text, [], key, value, near);
  return `${text.trimEnd()}\n${keys.length ? "" : "\n"}${key}: ${value}\n`;
}

/** Writes one link: where the address is linked already, else in `file`. Returns the file. */
export function setLink(root: string, file: string, key: string, refs: string[]): string {
  const ws = new Workspace(root);
  const at = mapFiles(ws).find((f) => key in parsed(ws.read(f))) ?? ws.find(file);
  if (at) ws.update(at, put(ws.read(at), key, refs));
  else ws.create(file, put(HEADER, key, refs));
  ws.commit(false);
  return at ?? file;
}

/** Copies links to another address: `to` gives the new key of a link, or null to leave it out. */
export function copyLinks(ws: Workspace, to: (key: string) => string | null): void {
  for (const f of mapFiles(ws)) {
    const before = ws.read(f);
    let text = before;
    for (const [key, value] of Object.entries(parsed(before))) {
      const copy = to(key);
      if (copy) text = put(text, copy, [value].flat() as string[]);
    }
    if (text !== before) ws.update(f, text);
  }
}
/** Renames every link of a line that got another number, keeping its place, value and comments. */
export function moveLinks(ws: Workspace, from: string, to: string): void {
  const key = new RegExp(`^(["']?)${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[#/:"'])`, "gm");
  for (const f of mapFiles(ws)) {
    const text = ws.read(f);
    const moved = text.replace(key, `$1${to}`);
    if (moved !== text) ws.update(f, moved);
  }
}
/** For a new line, `<address>@v<n>`, of a feature or library: everything linked under the line it was copied from. */
export const underLine = (from: string, to: string) => (key: string) => (key === from || key.startsWith(`${from}#`) || key.startsWith(`${from}/`) ? to + key.slice(from.length) : null);

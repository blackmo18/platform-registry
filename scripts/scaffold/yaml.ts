import { isCollection, isMap, isPair, parseDocument, stringify, type Node } from "yaml";
import { ScaffoldError } from "./workspace";

export const toYaml = (value: unknown) => stringify(value, { lineWidth: 0 });

const lineStart = (s: string, at: number) => s.lastIndexOf("\n", at - 1) + 1;
const indentAt = (s: string, at: number) => s.slice(lineStart(s, at)).search(/\S/);
const indented = (value: unknown, by: number) => toYaml(value).trimEnd().split("\n").map((l) => " ".repeat(by) + l).join("\n");

export const parsed = (source: string) => (parseDocument(source).toJS() ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Adds one entry to the map (or, with no key, one item to the list) at `at`, creating what is missing on
 * the way. Only lines are added: comments, spacing and quoting of the rest stay exactly as written.
 */
export function append(source: string, at: string[], key: string | null, value: unknown): string {
  const doc = parseDocument(source);
  let depth = at.length;
  while (depth > 0 && !isCollection(doc.getIn(at.slice(0, depth), true))) depth--;
  const node = (depth ? doc.getIn(at.slice(0, depth), true) : doc.contents) as Node;
  if (!isCollection(node)) throw new ScaffoldError(`Cannot add to ${at.join(".")}: the file is not laid out as expected. Add it by hand.`);
  const added = at.slice(depth).reduceRight<unknown>((v, k) => ({ [k]: v }), key === null ? [value] : { [key]: value });
  const range = node.range!;

  if (!node.items.length) {
    // `uses: []` or `paths: {}` becomes a block on the lines below its key.
    const block = `\n${indented(added, indentAt(source, range[0]) + 2)}`;
    return source.slice(0, range[0]).replace(/[ \t]+$/, "") + block + source.slice(range[1]);
  }
  if (node.flow) throw new ScaffoldError(`Cannot add to ${at.join(".")}: it is written on one line. Add it by hand.`);
  const first = node.items[0];
  const start = ((isPair(first) ? first.key : first) as Node).range![0];
  const last = node.items.at(-1);
  const lastNode = (isMap(node) && isPair(last) ? (last.value ?? last.key) : last) as Node;
  let end = lastNode.range![1];
  while (/\s/.test(source[end - 1])) end--;
  const eol = source.indexOf("\n", end);
  const cut = eol < 0 ? source.length : eol;
  return `${source.slice(0, cut)}\n${indented(added, indentAt(source, start))}${source.slice(cut)}`;
}

/**
 * Replaces the scalar at `at` (e.g. ["features", "register"]) with `value`, keeping the rest of the
 * file, comments included, as written. Adds the entry with `append` when it is not there.
 */
export function setValue(source: string, at: string[], value: string): string {
  const node = parseDocument(source).getIn(at, true) as Node | undefined;
  if (!node) return append(source, at.slice(0, -1), at[at.length - 1], value);
  if (isCollection(node) || !node.range) throw new ScaffoldError(`Cannot set ${at.join(".")}: it is not a single value. Change it by hand.`);
  return source.slice(0, node.range[0]) + value + source.slice(node.range[1]);
}

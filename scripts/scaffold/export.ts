import { isMap, isSeq, parseDocument, type Node, type YAMLMap } from "yaml";
import { expectedFile, kindOf, type Address } from "../../src/core/address";
import { mapKey } from "../../src/core/code-map";
import { copyLinks } from "../code/links";
import { functionFingerprint } from "../../src/core/model/fingerprint";
import { ArchitectureLoader } from "../../src/core/model/load";
import { FunctionSchema } from "../../src/core/model/schemas";
import type { Feature, FunctionEntity } from "../../src/core/model/types";
import { slug } from "../../src/core/text";
import { headerOf, withHeader } from "./templates";
import { ScaffoldError, Workspace, type Change } from "./workspace";
import { parsed, toYaml } from "./yaml";

export interface ExportOptions {
  /** `<platform>/<service>/<feature>` */
  feature: string;
  /** The group's id, as written or as worked out from its title. */
  group: string;
  root: string;
  dryRun?: boolean;
  /** For tests: the date written as `final.since`. */
  today?: string;
}

const lineStart = (s: string, at: number) => s.lastIndexOf("\n", at - 1) + 1;
const today = () => new Date().toISOString().slice(0, 10);
const camelOf = (title: string) => slug(title).split("-").map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join("");
const lower = (name: string) => name[0].toLowerCase() + name.slice(1);

/**
 * The text of a list node as written (comments included), moved to start at `indent` spaces: copying it
 * into another file keeps what the author wrote, not a re-serialised version of it.
 */
export function itemText(source: string, node: Node, indent: number, cut: [number, number][] = []): string {
  const from = lineStart(source, node.range![0]);
  let to = node.range![1];
  while (/\s/.test(source[to - 1])) to--;
  let text = source.slice(from, to);
  for (const [a, b] of [...cut].sort((x, y) => y[0] - x[0])) text = text.slice(0, a - from) + text.slice(b - from);
  const lines = text.split("\n");
  const base = lines[0].search(/\S/);
  return lines.map((l) => (l.trim() ? " ".repeat(indent) + l.slice(Math.min(base, l.search(/\S/))) : "")).join("\n");
}

/** The YAML node of the group with this id in a feature's `processes:`. */
function groupNode(source: string, id: string): YAMLMap | undefined {
  const list = parseDocument(source).get("processes", true);
  if (!isSeq(list)) return undefined;
  return list.items.find((it): it is YAMLMap => isMap(it) && it.has("group") && (String(it.get("id") ?? "") || slug(String(it.get("group")))) === id);
}

/** The fingerprint a function file's content has, as `npm run check` works it out. */
export function fingerprintOf(text: string): string {
  return functionFingerprint(FunctionSchema.parse(parsed(text)) as Record<string, unknown>);
}

/**
 * `npm run export`: copies a final group of a feature into a new private function of the same service,
 * with the group's id. The feature is left as it is: once the two match, the group shows that it can be
 * replaced by a call to the function, and the architect swaps it when they choose.
 */
export async function exportGroup(o: ExportOptions): Promise<Change[]> {
  if (kindOf(o.feature) !== "feature") throw new ScaffoldError(`"${o.feature}" is not a feature address. Write it as <platform>/<service>/<feature>, e.g. student/student/register.`);
  const { model } = await new ArchitectureLoader(o.root).load();
  const feature = model.entities[o.feature] as Feature | undefined;
  if (!feature) throw new ScaffoldError(`There is no feature ${o.feature}. Run npm run check to see what exists.`);
  const group = feature.groups.find((g) => g.id === o.group);
  if (!group)
    throw new ScaffoldError(`${feature.name} has no group "${o.group}". Its groups: ${feature.groups.map((g) => g.id).join(", ") || "none"}.`);
  if (!group.final)
    throw new ScaffoldError(`Group "${group.title}" is not final. Add \`final: true\` to it in architecture/${feature.source.file} when it is settled, then export it.`);
  // A function's process runs its steps in order: exporting would quietly drop "side by side".
  if (group.parallel)
    throw new ScaffoldError(`Group "${group.title}" is parallel, and a function's process has no parallel yet, so its steps would run one after another. Keep it as a group for now.`);
  // A function returns to whoever calls it: it cannot be the step that answers the feature's own caller.
  const replies = feature.steps.filter((st) => st.group === group.id && st.kind === "response");
  if (replies.length)
    throw new ScaffoldError(`Group "${group.title}" has a response step (${replies.map((st) => st.id).join(", ")}): it replies to the caller of ${feature.address}, which a function cannot do. Move it out of the group, then export.`);
  const errors = model.diagnostics.filter((d) => d.severity === "error" && d.file === feature.source.file);
  if (errors.length)
    throw new ScaffoldError(`architecture/${feature.source.file} has ${errors.length} error(s). Fix them first (npm run check), so the function starts from a working process.`);

  const fnAddr: Address = `${feature.service}/fn/${group.id}`;
  const ws = new Workspace(o.root);
  const rel = expectedFile(fnAddr)!;
  if (model.entities[fnAddr] || ws.find(rel))
    throw new ScaffoldError(`${model.entities[feature.service]?.name ?? feature.service} already has a function with the id ${group.id} (architecture/${ws.find(rel) ?? (model.entities[fnAddr] as FunctionEntity).source.file}). Rename the group's id, or remove that function.`);

  const source = ws.read(feature.source.file);
  const node = groupNode(source, group.id);
  const steps = node?.get("steps", true) as Node | undefined;
  if (!node || !isSeq(steps)) throw new ScaffoldError(`Cannot find the steps of "${group.title}" in architecture/${feature.source.file}: it is not laid out as expected.`);

  // Links out of the group say where the feature goes after it: they stay in the feature, not the function.
  const ids = new Set(steps.items.map((st) => String((st as YAMLMap).get("id"))));
  const cut: [number, number][] = [];
  for (const st of steps.items) {
    const pair = isMap(st) ? st.items.find((p) => (p.key as { value?: unknown })?.value === "next") : undefined;
    if (!pair || !isSeq(pair.value)) continue;
    const targets = pair.value.items.map((l) => String((l as YAMLMap).get("to")));
    if (targets.every((t) => ids.has(t))) continue;
    if (targets.some((t) => ids.has(t)))
      throw new ScaffoldError(`Step "${(st as YAMLMap).get("id")}" links both inside and out of "${group.title}". Split those links over two steps, then export.`);
    let end = (pair.value as Node).range![1];
    while (/\s/.test(source[end - 1])) end--;
    const eol = source.indexOf("\n", end);
    cut.push([lineStart(source, (pair.key as Node).range![0]), eol < 0 ? source.length : eol + 1]);
  }

  const field = (name: string) => ({ name: lower(name), type: name });
  const head = {
    ...headerOf("function", group.id, camelOf(group.title)),
    version: "1.0.0",
    type: "function",
    description: group.description ?? group.title,
    signature: { input: (group.in.names ?? []).map(field), output: (group.out.names ?? []).map(field) },
  };
  const content = `${toYaml(head)}processes:\n${itemText(source, steps, 2, cut)}\n`;
  // The function starts with the group's code links, and its steps with theirs. The feature keeps its own.
  const links = new Map([[mapKey(model, o.feature, group.id), fnAddr], ...[...ids].map((id): [string, string] => [mapKey(model, o.feature, id), `${fnAddr}#${id}`])]);
  copyLinks(ws, (key) => {
    // A part of a step's pattern goes with its step.
    const [host, part] = key.split(/\/(?=[^/#]*$)/);
    return links.get(key) ?? (host.includes("#") && ids.has(host.split("#")[1]) && links.has(host) ? `${links.get(host)}/${part}` : null);
  });
  const final = `# Settled: npm run check warns when this changes. To accept a change: npm run freeze -- ${fnAddr}\nfinal:\n  since: ${o.today ?? today()}\n  fingerprint: ${fingerprintOf(content)}\n`;
  ws.create(rel, withHeader(o.root, rel, "function", `# Exported from group "${group.title}" of ${feature.address}.\n${content}${final}`));
  return ws.commit(!!o.dryRun);
}

/**
 * `npm run freeze`: marks a function final as it is now: writes `final.since` (today) and the fingerprint
 * of its content, replacing an earlier `final:` block. Nothing else in the file changes.
 */
export function freeze(o: { function: string; root: string; dryRun?: boolean; today?: string }): Change[] {
  if (kindOf(o.function) !== "function") throw new ScaffoldError(`"${o.function}" is not a function address, e.g. student/student/fn/get-additional-data.`);
  const ws = new Workspace(o.root);
  const rel = ws.find(expectedFile(o.function)!);
  if (!rel) throw new ScaffoldError(`There is no file for ${o.function} (looked for architecture/${expectedFile(o.function)}).`);
  const source = ws.read(rel);
  let fingerprint: string;
  try {
    fingerprint = fingerprintOf(source);
  } catch {
    throw new ScaffoldError(`architecture/${rel} doesn't pass its schema. Fix it first (npm run check).`);
  }
  const block = `final:\n  since: ${o.today ?? today()}\n  fingerprint: ${fingerprint}\n`;
  const doc = parseDocument(source);
  const pair = isMap(doc.contents) ? doc.contents.items.find((p) => (p.key as { value?: unknown })?.value === "final") : undefined;
  let text: string;
  if (pair) {
    const from = lineStart(source, (pair.key as Node).range![0]);
    let to = (pair.value as Node).range![1];
    while (/\s/.test(source[to - 1])) to--;
    const eol = source.indexOf("\n", to);
    text = source.slice(0, from) + block + (eol < 0 ? "" : source.slice(eol + 1));
  } else text = `${source.replace(/\s*$/, "\n")}${block}`;
  ws.update(rel, text);
  return ws.commit(!!o.dryRun);
}

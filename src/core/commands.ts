import type { Address } from "./address";
import { toFlowYaml } from "./yamlText";
import type { Group } from "./model/types";

/** Commands and snippets the app shows with a Copy button. The app itself never writes files. */

export const exportCommand = (feature: Address, group: string) => `npm run export -- ${feature} ${group}`;
export const freezeCommand = (fn: Address) => `npm run freeze -- ${fn}`;

/** A function reference as a step in its own service writes it: fn/<id>. */
const fnRef = (fn: Address) => `fn/${fn.split("/").at(-1)}`;

/**
 * The step that would replace a group by a call to its function: the same id, so `next:` links and
 * `ack: after` still point at it, with the group's in, out and emits, and the links its steps make out
 * of the group (or the group's `next: end`).
 */
export function swapSnippet(g: Group, fn: Address, exits: { to: string; when?: string; pass?: string[] }[]): string {
  const lines = [`- id: ${g.id}`, "  kind: processing", `  label: ${g.title}`];
  const list = (key: string, v: { names?: string[]; text?: string }) => {
    if (v.names?.length) lines.push(`  ${key}: [${v.names.join(", ")}]`);
    else if (v.text) lines.push(`  ${key}: ${toFlowYaml(v.text)}`);
  };
  list("in", g.in);
  list("out", g.out);
  lines.push("  calls:", `    - to: ${fnRef(fn)}`);
  if (g.emits.length) lines.push(`  emits: [${g.emits.join(", ")}]`);
  if (g.next === "end") lines.push("  next: end");
  else if (exits.length) {
    lines.push("  next:");
    for (const l of exits) {
      lines.push(`    - to: ${l.to}`);
      if (l.when) lines.push(`      when: ${toFlowYaml(l.when)}`);
      if (l.pass?.length) lines.push(`      pass: [${l.pass.join(", ")}]`);
    }
  }
  return lines.join("\n");
}

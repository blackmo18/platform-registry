import type { Address } from "./address";
import { toFlowYaml } from "./yamlText";
import type { Group } from "./model/types";

/** Commands and snippets the app shows with a Copy button. The app itself never writes files. */

export const exportCommand = (feature: Address, group: string) => `npm run export -- ${feature} ${group}`;
export const freezeCommand = (fn: Address) => `npm run freeze -- ${fn}`;

/** A function reference as a step in its own service writes it: fn/<id>. */
const fnRef = (fn: Address) => `fn/${fn.split("/").at(-1)}`;

/** A group some step calls: swapping it is changing what that step calls to the function. */
export const swapCallSnippet = (fn: Address) => `- to: ${fnRef(fn)}`;

/**
 * The step that would replace an inline group by a call to its function: the same id, so `next:`, `calls:` and
 * `ack: after` still point at it, with the group's in and out. A group that is run inline may have steps
 * that link out of it: those links go on the step (or the group's `next: end`). A called group has none.
 */
export function swapSnippet(g: Group, fn: Address, exits: { to: string; when?: string; otherwise?: true; pass?: string[] }[] = []): string {
  const lines = [`- id: ${g.id}`, "  kind: processing", `  label: ${g.title}`];
  const list = (key: string, v: { names?: string[]; text?: string }) => {
    if (v.names?.length) lines.push(`  ${key}: [${v.names.join(", ")}]`);
    else if (v.text) lines.push(`  ${key}: ${toFlowYaml(v.text)}`);
  };
  list("in", g.in);
  list("out", g.out);
  lines.push("  calls:", `    - to: ${fnRef(fn)}`);
  if (g.next === "end") lines.push("  next: end");
  else if (exits.some((l) => l.when || l.otherwise)) {
    lines.push("  next:", "    when:");
    for (const l of exits) {
      const arm = toFlowYaml(`${l.when ?? "else"} -> ${l.to}`);
      lines.push(l.pass?.length ? `      - ${arm}: { pass: [${l.pass.join(", ")}] }` : `      - ${arm}`);
    }
  } else if (exits.length) {
    lines.push("  next:");
    for (const l of exits) {
      lines.push(`    - to: ${l.to}`);
      if (l.pass?.length) lines.push(`      pass: [${l.pass.join(", ")}]`);
    }
  }
  return lines.join("\n");
}

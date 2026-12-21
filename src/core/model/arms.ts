/**
 * The arms of `next: when`, read like Kotlin's `when`: each arm is one line, `<condition> -> <step>`
 * (or `<condition> then <step>`), tried top to bottom; the first that holds wins. `else -> <step>` is the
 * last arm. The target is the last word, since a step id has no spaces, so `then` or `->` may also appear
 * inside the condition. No YAML is parsed here: an arm arrives as a plain string.
 */

/** A step id, or `end`. */
export const ARM_TARGET = "[a-z0-9]+(?:[-_][a-z0-9]+)*";
export const ARM_PATTERN = `^(.*\\S)\\s+(then|->)\\s+(${ARM_TARGET})$`;
const ARM = new RegExp(ARM_PATTERN);

export interface Arm {
  /** The condition, as written; absent for `else`. */
  when?: string;
  otherwise?: true;
  to: string;
  /** How it was written: `then` is accepted, and `npm run tidy` rewrites it to `->`. */
  sep: "then" | "->";
  pass?: string[];
}

/** An arm as written: a string, or `{ "<arm>": { pass: [...] } }` when it says what goes along. */
export type ArmDoc = string | Record<string, { pass?: string[] }>;

export const armText = (a: ArmDoc) => (typeof a === "string" ? a : Object.keys(a)[0] ?? "");

export function parseArm(a: ArmDoc): Arm | null {
  const m = armText(a).match(ARM);
  if (!m) return null;
  const [, cond, sep, to] = m;
  const pass = typeof a === "string" ? undefined : Object.values(a)[0]?.pass;
  return { ...(cond === "else" ? { otherwise: true as const } : { when: cond }), to, sep: sep as Arm["sep"], ...(pass ? { pass } : {}) };
}

/** `then` → `->` in one arm's text, keeping the condition and target as written. */
export const tidyArm = (text: string) => text.replace(ARM, (_, cond: string, _sep: string, to: string) => `${cond} -> ${to}`);

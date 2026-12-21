import { isMap, isPair, isScalar, isSeq, parseDocument, visit, type Scalar } from "yaml";
import { ARM_TARGET, parseArm } from "./model/arms";

/** The separator of an arm in the file's own text: the last `then` before the target, and the closing quote if any. */
const THEN = new RegExp(`(\\S)(\\s+)then(\\s+)(${ARM_TARGET})(["']?)$`);

/**
 * Rewrites `then` to `->` in every arm of a `next: when` branch, so files read the same. Only the word
 * changes: comments, quoting, spacing and everything else stay byte for byte. Returns the new text and
 * how many arms changed.
 */
export function tidyArms(text: string): { text: string; changed: number } {
  const doc = parseDocument(text, { keepSourceTokens: true });
  const edits: [number, number][] = [];
  visit(doc, {
    Pair(_, pair) {
      if (!isPair(pair) || !isScalar(pair.key) || pair.key.value !== "next" || !isMap(pair.value)) return;
      const when = pair.value.get("when", true);
      if (!isSeq(when)) return;
      for (const item of when.items) {
        // An arm is a string, or a one-key map { "<arm>": { pass } }: the string is the scalar or the key.
        const s = (isScalar(item) ? item : isMap(item) && isPair(item.items[0]) && isScalar(item.items[0].key) ? item.items[0].key : null) as Scalar | null;
        if (!s || typeof s.value !== "string" || parseArm(s.value)?.sep !== "then" || !s.range) continue;
        edits.push([s.range[0], s.range[1]]);
      }
    },
  });
  let out = text;
  let changed = 0;
  // From the end, so earlier offsets stay right.
  for (const [a, b] of edits.sort((x, y) => y[0] - x[0])) {
    const raw = out.slice(a, b);
    const next = raw.replace(THEN, "$1$2->$3$4$5");
    if (next === raw) continue;
    out = out.slice(0, a) + next + out.slice(b);
    changed++;
  }
  return { text: out, changed };
}

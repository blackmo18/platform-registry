import { codeText, type CodeRef } from "../../src/core/code-ref";
import { holds, namesOf, ownEntries, type Entry, type Place } from "../../src/core/code-search";
import type { Model } from "../../src/core/model/types";
import type { Checkout } from "./checkout";
import { shapeOf, under, type Shape } from "./shape";

/**
 * built: the file and symbol are there. unsure: the name is there, but no declaration of it. planned: a draft's
 * code that isn't written yet. broken: a served line's code is gone.
 */
export type State = "built" | "unsure" | "planned" | "broken";
export interface Check {
  entry: Entry;
  ref: CodeRef;
  state: State;
  place: Place | null;
  /** What is missing, and where it seems to be now. */
  why?: string;
  found?: string[];
}

export function checkLink(c: Checkout, entry: Entry, ref: CodeRef): Check {
  // A layer is a folder, not a file.
  if (entry.kind === "layer") {
    const there = under(c, ref.path).length > 0;
    return { entry, ref, state: there ? "built" : entry.planned ? "planned" : "broken", place: null, ...(there ? {} : { why: `no code in ${ref.path}/` }) };
  }
  const text = c.read(ref.path);
  if (text !== null && holds(ref.path, text, ref.symbol)) {
    const place = ref.symbol ? c.place(ref.path, ref.symbol) : null;
    if (!place || place.declared) return { entry, ref, state: "built", place };
    // A call, a comment or a log text may be all that is left of it, so this never counts as built.
    return { entry, ref, state: "unsure", place, why: `${ref.path} mentions ${ref.symbol}, but no declaration was found`, found: elsewhere(c, ref) };
  }
  return { entry, ref, state: entry.planned ? "planned" : "broken", place: null, why: text === null ? `no file ${ref.path}` : `no ${ref.symbol} in ${ref.path}`, found: elsewhere(c, ref) };
}

/** Where the symbol is declared now, or a file with the same name: nearest path first, three at most. */
function elsewhere(c: Checkout, ref: CodeRef): string[] {
  const seg = ref.path.split("/");
  const near = (f: string) => {
    const s = f.split("/");
    return (s[s.length - 1] === seg[seg.length - 1] ? 5 : 0) + s.slice(0, -1).filter((x) => seg.includes(x)).length - s.length * 0.1;
  };
  const others = c.sources().filter((f) => f !== ref.path);
  const names = ref.symbol ? namesOf(ref.symbol) : [];
  const name = names[names.length - 1];
  const hits = name
    ? others.filter((f) => {
        const text = c.read(f);
        return !!text?.includes(name) && holds(f, text, ref.symbol) && !!c.place(f, ref.symbol!)?.declared;
      })
    : others.filter((f) => f.endsWith(`/${seg[seg.length - 1]}`) || f === seg[seg.length - 1]);
  return hits.sort((a, b) => near(b) - near(a) || (a < b ? -1 : 1)).slice(0, 3).map((f) => codeText({ path: f, symbol: ref.symbol }));
}

/** Every link of a service or library, or of one feature in it, looked up in its checkout. */
export function verify(m: Model, scope: string, c: Checkout, owner?: string): { checks: Check[]; unlinked: Entry[]; shape: Shape[] } {
  const entries = ownEntries(m, scope).filter((e) => !owner || e.owner === owner);
  return {
    checks: entries.flatMap((e) => e.code.map((ref) => checkLink(c, e, ref))),
    unlinked: entries.filter((e) => e.kind === "step" && !e.code.length),
    shape: shapeOf(m, scope, c, entries),
  };
}

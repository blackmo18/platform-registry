import { isMap, isPair, isScalar, isSeq, LineCounter, parseDocument, type Node } from "yaml";

/** A parsed YAML file that can say where any value sits, so every problem gets a line and column. */
export interface Located {
  data: unknown;
  /** JSON-pointer-like key ("steps.2.calls.0.to") → [line, col], 1-based. */
  positions: Record<string, [number, number]>;
  syntaxErrors: { message: string; line: number; col: number }[];
}

export function parseYamlLocated(source: string): Located {
  const lc = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lc, prettyErrors: false, uniqueKeys: true });
  const positions: Record<string, [number, number]> = {};
  const at = (offset: number): [number, number] => {
    const p = lc.linePos(offset);
    return [p.line, p.col];
  };
  const walk = (node: Node | null | undefined, path: string) => {
    if (!node) return;
    if (node.range) positions[path] ??= at(node.range[0]);
    if (isMap(node)) {
      for (const pair of node.items) {
        if (!isPair(pair) || !isScalar(pair.key)) continue;
        const key = String(pair.key.value);
        const child = path ? `${path}.${key}` : key;
        if (pair.key.range) positions[child] = at(pair.key.range[0]);
        walk(pair.value as Node, child);
      }
    } else if (isSeq(node)) {
      node.items.forEach((item, i) => walk(item as Node, path ? `${path}.${i}` : String(i)));
    }
  };
  walk(doc.contents as Node, "");
  return {
    data: doc.errors.length ? null : doc.toJS(),
    positions,
    syntaxErrors: doc.errors.map((e) => {
      const [line, col] = e.linePos?.[0] ? [e.linePos[0].line, e.linePos[0].col] : [1, 1];
      return { message: e.message.split("\n")[0], line, col };
    }),
  };
}

/** Finds the closest known position for a path, walking up to its parents. */
export function positionOf(positions: Record<string, [number, number]>, path: (string | number)[]): [number, number] {
  for (let n = path.length; n >= 0; n--) {
    const hit = positions[path.slice(0, n).join(".")];
    if (hit) return hit;
  }
  return [1, 1];
}

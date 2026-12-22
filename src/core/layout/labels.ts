/**
 * Where the line labels of the landing page go. Pure, so drawing and tests share it.
 *
 * The lines are curves and keep their shape; only the label moves. It sits as near the middle of its line
 * as it can without covering a box or another label: on the line if there is room, else just beside it.
 */
import type { Point, Rect } from "./route";

export interface Curve {
  source: Rect;
  target: Rect;
  /** Which way it leaves: down to a lower row, or sideways to a box on the same row. */
  side: "down" | "right" | "left";
  label: string;
}

/** A one-line label as `.fel` draws it: 12px text, cut off at 240px. Wide enough for the text, never short. */
const SIZE = { charW: 7.2, pad: 16, max: 240, h: 24 };
/** Room kept around a label. */
const GAP = 4;
const COST = { box: 1_000_000, label: 1_000_000, line: 60, outside: 5_000, beside: 1.5 };
const STEPS = 24;

export const labelSize = (text: string) => ({ width: Math.min(SIZE.max, Math.ceil(text.length * SIZE.charW) + SIZE.pad), height: SIZE.h });

/** The room a band's title and note take in its top-left corner, so labels leave them readable. */
export const headingRect = (band: Point, title: string, note = ""): Rect => ({ x: band.x, y: band.y, width: Math.max(title.length * 8.5, note.length * 6.6) + 24, height: 60 });

/** How far a curve's handle reaches; the same rule as React Flow's `getBezierPath`. */
const reach = (d: number) => (d >= 0 ? 0.5 * d : 0.25 * 25 * Math.sqrt(-d));

/** Points along the curve React Flow draws between two boxes. */
export function curvePoints({ source: s, target: t, side }: Curve): Point[] {
  const down = side === "down";
  const way = side === "left" ? -1 : 1;
  const a = down ? { x: s.x + s.width / 2, y: s.y + s.height } : { x: way > 0 ? s.x + s.width : s.x, y: s.y + s.height / 2 };
  const b = down ? { x: t.x + t.width / 2, y: t.y } : { x: way > 0 ? t.x : t.x + t.width, y: t.y + t.height / 2 };
  const r = reach(down ? b.y - a.y : way * (b.x - a.x));
  const [p, q] = down ? [{ x: a.x, y: a.y + r }, { x: b.x, y: b.y - r }] : [{ x: a.x + way * r, y: a.y }, { x: b.x - way * r, y: b.y }];
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const u = i / STEPS;
    const v = 1 - u;
    const at = (k: "x" | "y") => v * v * v * a[k] + 3 * v * v * u * p[k] + 3 * v * u * u * q[k] + u * u * u * b[k];
    return { x: at("x"), y: at("y") };
  });
}

const hits = (a: Rect, b: Rect, gap: number) =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
const inside = (p: Point, r: Rect) => p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;

/** The centre of each curve's label, in order. `frame` is the drawing: labels stay in it when they can. */
export function placeLabels(curves: Curve[], boxes: Rect[], frame: Rect): Point[] {
  const paths = curves.map(curvePoints);
  const taken: Rect[] = [];
  const out: Point[] = [];
  const length = (i: number) => Math.hypot(paths[i][0].x - paths[i][STEPS].x, paths[i][0].y - paths[i][STEPS].y);
  // Short lines have the fewest free spots near them, so their labels go first.
  for (const i of curves.map((_, k) => k).sort((a, b) => length(a) - length(b) || a - b)) {
    const { width, height } = labelSize(curves[i].label);
    const middle = paths[i][STEPS / 2];
    let best = middle;
    let bestCost = Infinity;
    for (const p of paths[i])
      for (let dy = -120; dy <= 120; dy += 8)
        for (const dx of dy === 0 ? [0, -width / 2 - 8, width / 2 + 8] : [0, -width / 4, width / 4]) {
          const at = { x: p.x + dx, y: p.y + dy };
          let cost = Math.hypot(p.x - middle.x, p.y - middle.y) + COST.beside * (Math.abs(dx) + Math.abs(dy));
          if (cost >= bestCost) continue;
          const rect = { x: at.x - width / 2, y: at.y - height / 2, width, height };
          for (const b of boxes) if (hits(rect, b, GAP)) cost += COST.box;
          for (const l of taken) if (hits(rect, l, GAP)) cost += COST.label;
          if (rect.x < frame.x || rect.y < frame.y || rect.x + width > frame.x + frame.width || rect.y + height > frame.y + frame.height) cost += COST.outside;
          if (cost >= bestCost) continue;
          paths.forEach((path, k) => {
            if (k !== i && path.some((q) => inside(q, rect))) cost += COST.line;
          });
          if (cost < bestCost) [best, bestCost] = [at, cost];
        }
    out[i] = best;
    taken.push({ x: best.x - width / 2, y: best.y - height / 2, width, height });
  }
  return out;
}

/**
 * Where the landing page's line labels go. The lines are bezier curves drawn from box to box, whatever is
 * between; a label moves along its own curve, or just beside it, to a spot no box or other label covers.
 * Pure, so the canvas (also after a drag) and the tests share it. It never moves a box or a line.
 */
import type { Point, Rect } from "./route";

export type Side = "top" | "right" | "bottom" | "left";
export interface LabelledLine {
  id: string;
  label: string;
  source: Rect;
  target: Rect;
  from: Side;
  to: Side;
}

/** Mirrors `.fel`: one line of text, cut off at its max-width. Generous, so bold (lit) text fits too. */
const TEXT = { charW: 6.6, pad: 22, max: 240, height: 26 };
const GAP = 4;
const SAMPLES = 40;
const COST = { hit: 1_000_000, title: 20_000, line: 150, away: 4, middle: 0.4 };

export const labelSize = (text: string) => ({ width: Math.min(TEXT.max, text.length * TEXT.charW + TEXT.pad), height: TEXT.height });

const OUT: Record<Side, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };

/** The middle of a box's side, and the curve's control point off it: the same curve React Flow draws. */
function anchor(r: Rect, side: Side, other: Point): [Point, Point] {
  const out = OUT[side];
  const at = { x: r.x + (r.width * (1 + out.x)) / 2, y: r.y + (r.height * (1 + out.y)) / 2 };
  const ahead = (other.x - at.x) * out.x + (other.y - at.y) * out.y;
  const reach = ahead >= 0 ? ahead / 2 : 0.25 * 25 * Math.sqrt(-ahead);
  return [at, { x: at.x + out.x * reach, y: at.y + out.y * reach }];
}

/** Points along a line's curve, evenly spaced in t. */
export function curveOf(l: LabelledLine): Point[] {
  const end = (r: Rect, side: Side) => anchor(r, side, { x: 0, y: 0 })[0];
  const [a, b] = anchor(l.source, l.from, end(l.target, l.to));
  const [d, c] = anchor(l.target, l.to, a);
  return Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const t = i / SAMPLES;
    const u = 1 - t;
    const mix = (k: "x" | "y") => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    return { x: mix("x"), y: mix("y") };
  });
}

const hits = (a: Rect, b: Rect) => a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.y < b.y + b.height + GAP && b.y < a.y + a.height + GAP;
const inside = (p: Point, r: Rect) => p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;

/** How far beside its curve a label may sit: half widths across, pixels up and down. */
const ACROSS = [0, -0.5, 0.5, -1, 1];
const DOWN = Array.from({ length: 21 }, (_, i) => (i - 10) * 9);

interface Around {
  boxes: Rect[];
  /** Lane headings: avoided, but less than boxes and labels. */
  titles?: Rect[];
  /** The area the lanes cover, from left to right: a label stays within it when it can. */
  within?: { left: number; right: number };
}

/** The centre of each line's label, by line id. */
export function placeLabels(lines: LabelledLine[], { boxes, titles = [], within }: Around): Map<string, Point> {
  const curves = new Map(lines.map((l) => [l.id, curveOf(l)]));
  const options = lines.map((l) => {
    const { width, height } = labelSize(l.label);
    const spots: { at: Point; rect: Rect; cost: number }[] = [];
    curves.get(l.id)!.forEach((p, i) => {
      if (i % 2) return;
      for (const dx of ACROSS)
        for (const dy of DOWN) {
          const at = { x: p.x + dx * (width + GAP * 2), y: p.y + dy };
          const rect = { x: at.x - width / 2, y: at.y - height / 2, width, height };
          let cost = Math.abs(i - SAMPLES / 2) * COST.middle + (Math.abs(at.x - p.x) / 4 + Math.abs(dy)) * COST.away;
          for (const b of boxes) if (hits(rect, b)) cost += COST.hit;
          for (const t of titles) if (hits(rect, t)) cost += COST.title;
          if (within && (rect.x < within.left || rect.x + width > within.right)) cost += COST.title;
          spots.push({ at, rect, cost });
        }
    });
    return { id: l.id, spots, free: spots.filter((s) => s.cost < COST.title).length };
  });
  // Lines with the fewest free spots choose first.
  const placed = new Map<string, Point>();
  const taken: Rect[] = [];
  for (const o of options.sort((a, b) => a.free - b.free || a.id.localeCompare(b.id))) {
    let best = o.spots[0];
    let bestCost = Infinity;
    // The costly checks (other labels, other lines) run only for spots that could still win: this runs on every drag frame.
    for (const s of o.spots) {
      if (s.cost >= bestCost) continue;
      let cost = s.cost + taken.filter((t) => hits(s.rect, t)).length * COST.hit;
      if (cost >= bestCost) continue;
      for (const [id, curve] of curves) if (id !== o.id && curve.some((q) => inside(q, s.rect))) cost += COST.line;
      if (cost < bestCost) [best, bestCost] = [s, cost];
    }
    placed.set(o.id, best.at);
    taken.push(best.rect);
  }
  return placed;
}

/**
 * Right-angle lines for the landing page. Pure, so layout, drawing and tests share it.
 *
 * PREFERRED STYLE, keep it: every line leaves the bottom of its box, enters the top of the other and
 * turns only at right angles. The server and the browser (after a drag) both route with `routeLines`,
 * so moving a box never changes how the diagram looks. See "Landing page diagram" in AGENTS.md.
 */
import { LABEL, labelHeight } from "./sizes";

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };

export interface Route {
  /** Corners of the line, both ends included. */
  points: Point[];
  label: Point;
}

interface Link {
  source: string;
  target: string;
  label?: string;
}

/** Room between a line and a box, and the straight run at both ends so arrowheads sit square. */
const CLEAR = 24;
const RADIUS = 10;
/** What a route pays, in pixels of extra length, for each thing that makes it harder to follow. */
const COST = { bend: 40, cross: 30, shared: 4, near: 2_000, hit: 1_000_000 };

const overlap = (a1: number, a2: number, b1: number, b2: number) => Math.min(a2, b2) - Math.max(a1, b1);

/** Whether the straight part a–b enters `r`, grown by `grow` on every side. */
function enters(a: Point, b: Point, r: Rect, grow: number): boolean {
  return (
    Math.min(a.x, b.x) < r.x + r.width + grow && Math.max(a.x, b.x) > r.x - grow &&
    Math.min(a.y, b.y) < r.y + r.height + grow && Math.max(a.y, b.y) > r.y - grow
  );
}

/** Drops repeated corners and corners in the middle of a straight run. */
function simplify(points: Point[]): Point[] {
  const between = (a: number, b: number, c: number) => (b - a) * (c - b) >= 0;
  return points.reduce<Point[]>((out, p) => {
    const last = out.at(-1);
    if (last && last.x === p.x && last.y === p.y) return out;
    const prev = out.at(-2);
    const straight =
      prev && last &&
      ((prev.x === last.x && last.x === p.x && between(prev.y, last.y, p.y)) ||
        (prev.y === last.y && last.y === p.y && between(prev.x, last.x, p.x)));
    return straight ? [...out.slice(0, -1), p] : [...out, p];
  }, []);
}

/** The price of running a–b next to a line already drawn. Lines that share a box may share a path. */
function meet(a: Point, b: Point, c: Point, d: Point, related: boolean): number {
  const upright = a.x === b.x;
  if (upright === (c.x === d.x)) {
    if (related || Math.abs(upright ? a.x - c.x : a.y - c.y) >= 8) return 0;
    const length = upright
      ? overlap(Math.min(a.y, b.y), Math.max(a.y, b.y), Math.min(c.y, d.y), Math.max(c.y, d.y))
      : overlap(Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(c.x, d.x), Math.max(c.x, d.x));
    return Math.max(0, length) * COST.shared;
  }
  const [v1, v2, h1, h2] = upright ? [a, b, c, d] : [c, d, a, b];
  const crosses = v1.x > Math.min(h1.x, h2.x) && v1.x < Math.max(h1.x, h2.x) && h1.y > Math.min(v1.y, v2.y) && h1.y < Math.max(v1.y, v2.y);
  return crosses ? COST.cross : 0;
}

const unique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

/** Heights and columns a line may turn at: beside every box and in the gaps between rows. */
function channels(rects: Rect[]) {
  const edges = unique(rects.flatMap((r) => [r.y, r.y + r.height]));
  const gaps = edges.slice(1).flatMap((y, i) => {
    const mid = Math.round((edges[i] + y) / 2);
    return [mid - 16, mid, mid + 16];
  });
  return {
    ys: unique([...gaps, ...rects.flatMap((r) => [r.y - CLEAR, r.y + r.height + CLEAR])]),
    xs: unique(rects.flatMap((r) => [r.x - CLEAR, r.x + r.width + CLEAR])),
  };
}

type Drawn = { link: Link; points: Point[] };

/** The cheapest path: down from the source, across, along one column, across, down into the target. */
function routeOne(link: Link, rects: Map<string, Rect>, grid: ReturnType<typeof channels>, drawn: Drawn[]): Point[] {
  const s = rects.get(link.source)!;
  const t = rects.get(link.target)!;
  const from = { x: s.x + s.width / 2, y: s.y + s.height };
  const to = { x: t.x + t.width / 2, y: t.y };
  const boxes = [...rects.values()];
  const y1s = unique([from.y + CLEAR, ...grid.ys.filter((y) => y >= from.y + CLEAR)]);
  const y2s = unique([to.y - CLEAR, ...grid.ys.filter((y) => y <= to.y - CLEAR)]);
  const xs = unique([from.x, to.x, ...grid.xs]);

  let best: Point[] = [from, to];
  let bestCost = Infinity;
  for (const y1 of y1s)
    for (const y2 of y2s)
      for (const x of xs) {
        const length = y1 - from.y + Math.abs(x - from.x) + Math.abs(y2 - y1) + Math.abs(to.x - x) + to.y - y2;
        if (length >= bestCost) continue;
        const points = simplify([from, { x: from.x, y: y1 }, { x, y: y1 }, { x, y: y2 }, { x: to.x, y: y2 }, to]);
        let cost = length + (points.length - 2) * COST.bend;
        for (let i = 1; i < points.length && cost < bestCost; i++) {
          const [a, b] = [points[i - 1], points[i]];
          const end = i === 1 || i === points.length - 1;
          for (const r of boxes) {
            if (enters(a, b, r, 0)) cost += COST.hit;
            else if (!end && enters(a, b, r, CLEAR / 3)) cost += COST.near;
          }
          for (const other of drawn) {
            const related = other.link.source === link.source || other.link.target === link.target;
            for (let k = 1; k < other.points.length; k++) cost += meet(a, b, other.points[k - 1], other.points[k], related);
          }
        }
        if (cost < bestCost) [best, bestCost] = [points, cost];
      }
  return best;
}

/** A spot on the line for its label, clear of boxes and other labels, and off other lines if it can be. */
function placeLabel(index: number, links: Link[], paths: Point[][], boxes: Rect[], taken: Rect[]): Point {
  const points = paths[index];
  const height = labelHeight(links[index].label ?? "");
  const lengths = points.slice(1).map((p, i) => Math.abs(p.x - points[i].x) + Math.abs(p.y - points[i].y));
  const middle = lengths.reduce((a, b) => a + b, 0) / 2;
  const hits = (a: Rect, b: Rect) => overlap(a.x, a.x + a.width, b.x, b.x + b.width) > -4 && overlap(a.y, a.y + a.height, b.y, b.y + b.height) > -4;

  let best = points[0];
  let bestCost = Infinity;
  let walked = 0;
  for (const [i, length] of lengths.entries()) {
    const [a, b] = [points[i], points[i + 1]];
    for (let step = 0; step <= length; step += 8) {
      const u = length ? step / length : 0;
      // On the line first; beside it only when the line itself has no free spot.
      for (const shift of [0, -(LABEL.w / 2 + 8), LABEL.w / 2 + 8]) {
        const at = { x: a.x + (b.x - a.x) * u + shift, y: a.y + (b.y - a.y) * u };
        const rect = { x: at.x - LABEL.w / 2, y: at.y - height / 2, width: LABEL.w, height };
        let cost = Math.abs(walked + step - middle) * 0.1 + (shift ? 5_000 : 0);
        for (const r of boxes) if (hits(rect, r)) cost += COST.hit;
        for (const r of taken) if (hits(rect, r)) cost += COST.hit;
        paths.forEach((path, k) => {
          if (k !== index && path.slice(1).some((p, j) => enters(path[j], p, rect, 0))) cost += 1_000;
        });
        if (cost < bestCost) [best, bestCost] = [at, cost];
      }
    }
    walked += length;
  }
  return best;
}

/** Routes every line between the boxes where they are now. Returns one route per link, in order. */
export function routeLines(rects: Map<string, Rect>, links: Link[]): Route[] {
  const grid = channels([...rects.values()]);
  const drawn: Drawn[] = [];
  for (const link of links) drawn.push({ link, points: routeOne(link, rects, grid, drawn) });
  const paths = drawn.map((d) => d.points);
  const boxes = [...rects.values()];
  const length = (points: Point[]) => points.slice(1).reduce((sum, p, i) => sum + Math.abs(p.x - points[i].x) + Math.abs(p.y - points[i].y), 0);
  const taken: Rect[] = [];
  const labels: Point[] = [];
  // Short lines have the fewest spots to choose from, so their labels go first.
  for (const i of paths.map((_, k) => k).sort((a, b) => length(paths[a]) - length(paths[b]))) {
    labels[i] = placeLabel(i, links, paths, boxes, taken);
    const height = labelHeight(links[i].label ?? "");
    taken.push({ x: labels[i].x - LABEL.w / 2, y: labels[i].y - height / 2, width: LABEL.w, height });
  }
  return paths.map((points, i) => ({ points, label: labels[i] }));
}

/** The line as an SVG path with rounded corners, pinned to where the drawing says its ends are. */
export function orthogonalPath(source: Point, target: Point, points: Point[]): string {
  const pinned = points.map((p, i) => {
    if (i === 0) return source;
    if (i === points.length - 1) return target;
    if (i === 1) return { x: source.x, y: p.y };
    if (i === points.length - 2) return { x: target.x, y: p.y };
    return p;
  });
  const toward = (from: Point, to: Point, max: number): Point => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const u = length ? Math.min(max, length / 2) / length : 0;
    return { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u };
  };
  const corners = pinned.slice(1, -1).map((p, i) => {
    const a = toward(p, pinned[i], RADIUS);
    const b = toward(p, pinned[i + 2], RADIUS);
    return `L ${a.x},${a.y} Q ${p.x},${p.y} ${b.x},${b.y}`;
  });
  const end = pinned.at(-1)!;
  return [`M ${source.x},${source.y}`, ...corners, `L ${end.x},${end.y}`].join(" ");
}

import type { Point, Rect } from "./route";

/** Space left between a box and the one it was dropped on. */
const GAP = 24;

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Where a dropped box ends up: where it was let go when that covers nothing, else the nearest place that is
 * clear of every other box and inside `area` (its lane). Only the dropped box moves. Null when there is no such
 * place. The nearest free place always touches the kept gap of some box, or the area's edge, on each axis it moves.
 */
export function freeSpot(dropped: Rect, others: Rect[], area?: Rect): Point | null {
  if (!others.some((o) => overlaps(dropped, o))) return { x: dropped.x, y: dropped.y };
  const [minX, maxX] = area ? [area.x, area.x + area.width - dropped.width] : [-Infinity, Infinity];
  const [minY, maxY] = area ? [area.y, area.y + area.height - dropped.height] : [-Infinity, Infinity];
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const at = (gap: number) => ({
    xs: [clamp(dropped.x, minX, maxX), ...others.flatMap((o) => [o.x - dropped.width - gap, o.x + o.width + gap])],
    ys: [clamp(dropped.y, minY, maxY), ...others.flatMap((o) => [o.y - dropped.height - gap, o.y + o.height + gap])],
  });
  const nearest = (gap: number) => {
    const { xs, ys } = at(gap);
    const blocked = others.map((o) => ({ x: o.x - gap, y: o.y - gap, width: o.width + gap * 2, height: o.height + gap * 2 }));
    let best: Point | null = null;
    let bestAway = Infinity;
    for (const x of xs)
      for (const y of ys) {
        if (x < minX || x > maxX || y < minY || y > maxY) continue;
        const away = Math.hypot(x - dropped.x, y - dropped.y);
        if (away < bestAway && !blocked.some((o) => overlaps({ ...dropped, x, y }, o))) [best, bestAway] = [{ x, y }, away];
      }
    return best;
  };
  // With the gap if there is room for it, else just not on top of anything.
  return nearest(GAP) ?? nearest(0);
}

/** Overlaps smaller than this are rounding. */
const SLACK = 0.5;
/** Rounds of pushing before giving up; a full lane can have no answer. */
const ROUNDS = 60;

/**
 * A box dropped on another pushes it: each gives way by half, along the axis they overlap least, and a pushed box
 * pushes on in the same way, until nothing covers anything. The idea is React Flow's node-collisions example
 * (https://reactflow.dev/examples/layout/node-collisions). Two things differ: boxes stay inside `area` (their
 * lane), so one at the edge leaves the rest of the way to the other; and only boxes the drop reaches move, so
 * boxes that merely sit close stay put. Returns the new places by id, of moved boxes only; empty when the drop
 * covers nothing. When pushing finds no answer, only the dropped box moves (`freeSpot`), or goes back to `began`.
 */
export function pushApart(boxes: ReadonlyMap<string, Rect>, dropped: string, area?: Rect, began?: Point | null): Map<string, Point> {
  const start = boxes.get(dropped);
  if (!start) return new Map();
  const at = new Map([...boxes].map(([id, r]) => [id, { ...r }]));
  const pushed = new Set([dropped]);
  const ids = [...boxes.keys()];
  /** Moves a box along one axis, no further than its lane allows; returns how far it got. A box already outside may stay there. */
  const move = (id: string, axis: "x" | "y", by: number) => {
    const r = at.get(id)!;
    const size = axis === "x" ? "width" : "height";
    const first = boxes.get(id)![axis];
    const min = area ? Math.min(area[axis], first) : -Infinity;
    const max = area ? Math.max(area[axis] + area[size] - r[size], first) : Infinity;
    const to = Math.max(min, Math.min(max, r[axis] + by));
    const got = to - r[axis];
    r[axis] = to;
    return got;
  };
  let clear = false;
  for (let round = 0; round < ROUNDS && !clear; round++) {
    clear = true;
    for (const [i, a] of ids.entries())
      for (const b of ids.slice(i + 1)) {
        if (!pushed.has(a) && !pushed.has(b)) continue;
        const A = at.get(a)!;
        const B = at.get(b)!;
        const dx = A.x + A.width / 2 - (B.x + B.width / 2);
        const dy = A.y + A.height / 2 - (B.y + B.height / 2);
        const px = (A.width + B.width) / 2 - Math.abs(dx);
        const py = (A.height + B.height) / 2 - Math.abs(dy);
        if (px <= SLACK || py <= SLACK) continue;
        clear = false;
        pushed.add(a).add(b);
        // The shorter way first; the other way when the lane leaves no room on it.
        for (const axis of px < py ? (["x", "y"] as const) : (["y", "x"] as const)) {
          const need = (axis === "x" ? px : py) + GAP;
          const way = (axis === "x" ? dx : dy) > 0 ? 1 : -1;
          let left = need - Math.abs(move(a, axis, (way * need) / 2));
          left -= Math.abs(move(b, axis, -way * left));
          if (left > SLACK) left -= Math.abs(move(a, axis, way * left));
          if (left <= GAP) break;
        }
      }
  }
  if (clear) return new Map([...at].filter(([id, r]) => r.x !== boxes.get(id)!.x || r.y !== boxes.get(id)!.y).map(([id, r]) => [id, { x: r.x, y: r.y }]));
  const spot = freeSpot(start, ids.filter((id) => id !== dropped).map((id) => boxes.get(id)!), area) ?? began;
  return new Map(spot ? [[dropped, spot]] : []);
}

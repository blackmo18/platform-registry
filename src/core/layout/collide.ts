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

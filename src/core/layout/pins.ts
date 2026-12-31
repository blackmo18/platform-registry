import { z } from "zod";
import type { Graph, GraphNode } from "../graph/types";
import { fnv1a, stableStringify } from "../model/fingerprint";
import { CONTROLS_ROOM } from "./dagre";
import type { Folds } from "./folds";
import { LANE_PADDING, rectOf } from "./sizes";

/**
 * Saved box positions. A layout is a set of pins keyed by node id: absolute pins keep what was placed
 * exactly where it was put, where deltas would drift whenever the automatic layout changes. A pin
 * for an id that no longer exists is simply ignored, so a stale file is harmless.
 */

/** Where one node sits: x and y relative to its parent (as React Flow stores them); w and h only for resized lanes and groups. */
export interface Pin {
  x: number;
  y: number;
  w?: number;
  h?: number;
  parent?: string;
}
export type Pins = Record<string, Pin>;

/** Most pins one page may hold; a guard for the save action, far above any real page. */
export const MAX_PINS = 2000;

const num = z.number().finite();
export const PinSchema = z.strictObject({ x: num, y: num, w: num.positive().optional(), h: num.positive().optional(), parent: z.string().min(1).optional() });
export const PinsSchema = z.record(z.string().min(1), PinSchema).refine((p) => Object.keys(p).length <= MAX_PINS, `at most ${MAX_PINS} pins`);
export const SeenSchema = z.array(z.string().min(1)).max(MAX_PINS);
/** Cards folded or opened by hand (see `folds.ts`). */
export const FoldsSchema = z.record(z.string().min(1), z.boolean()).refine((f) => Object.keys(f).length <= MAX_PINS, `at most ${MAX_PINS} folds`);
/** The file `layouts/<page>.json`. `seen` is every node id the page had when the layout was made. */
export const LayoutSchema = z.strictObject({ version: z.literal(1), page: z.string().min(1), pins: PinsSchema, folds: FoldsSchema.optional(), seen: SeenSchema.optional() });
export type Layout = z.infer<typeof LayoutSchema>;

/** Changes when any pin or fold changes, whatever the key order. Tells a draft whether the saved layout moved under it. */
export const fingerprintOfLayout = (pins: Pins, folds?: Folds) => fnv1a(stableStringify(folds && Object.keys(folds).length ? { pins, folds } : pins));

/** Space kept between a nudged box and the pinned box it was moved clear of. */
const GAP = 40;
/** How far a box may poke past its lane's edge before the lane grows: saved places are rounded. */
const EDGE = 1;

const rectOfNode = (n: GraphNode) => ({ ...rectOf(n.position, n.data.big), ...(n.width ? { width: n.width } : {}), ...(n.height ? { height: n.height } : {}) });
type Rect = ReturnType<typeof rectOfNode>;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** How far a lane grew to hold its boxes, and where its right and bottom edges were before. */
interface Growth { right: number; bottom: number; dw: number; dh: number }

/**
 * Puts pinned nodes where they were saved. Unpinned nodes keep their automatic place, except where they
 * would land on another box among their siblings (the boxes with the same parent, or the top level): then
 * they move down until they are clear. A lane grows to hold every box inside it, and the boxes below it
 * or to its right among its siblings move by as much as it grew, so an arrangement made by hand keeps its
 * gaps. `seen` is every node id the page had when the layout was made: `added` lists unpinned nodes not in
 * it (new since then; a folded branch is in it, so it is not new). `dropped` lists pins whose node is gone
 * or has a new parent.
 * `behind` names the card in front of each card that a platform or service opens: an unpinned one keeps its place
 * beside that card, wherever it was put.
 * Inner lanes are settled before the lanes around them. Each node is placed once; clearing an unpinned
 * box looks at the siblings placed before it. The same graph comes back when there is nothing to apply.
 */
export function applyPins(graph: Graph, pins: Pins | null, seen?: ReadonlySet<string>, behind?: ReadonlyMap<string, string>): { graph: Graph; added: string[]; dropped: string[] } {
  if (!pins || !Object.keys(pins).length) return { graph, added: [], dropped: [] };
  const ids = new Map(graph.nodes.map((n) => [n.id, n]));
  const dropped = Object.keys(pins).filter((id) => {
    const n = ids.get(id);
    return !n || pins[id].parent !== n.parentId;
  });
  const gone = new Set(dropped);
  const fresh = new Set<string>();

  const byId = new Map<string, GraphNode>();
  const siblings = new Map<string, string[]>(); // parent id ("" for the top level) → children, in graph order
  for (const n of graph.nodes) {
    const pin = pins[n.id];
    let placed = n;
    if (!pin || gone.has(n.id)) fresh.add(n.id);
    else placed = { ...n, position: { x: pin.x, y: pin.y }, ...(n.type === "lane" && pin.w ? { width: pin.w } : {}), ...(n.type === "lane" && pin.h ? { height: pin.h } : {}) };
    byId.set(n.id, placed);
    const key = n.parentId && ids.has(n.parentId) ? n.parentId : "";
    const list = siblings.get(key);
    if (list) list.push(n.id);
    else siblings.set(key, [n.id]);
  }

  // How far a node is on the page from its automatic place, its lane's move included. Cards come after the one in front.
  const shiftOf = (id: string): { x: number; y: number } => {
    const was = ids.get(id);
    if (!was) return { x: 0, y: 0 };
    const now = byId.get(id)!;
    const lane = was.parentId ? shiftOf(was.parentId) : { x: 0, y: 0 };
    return { x: lane.x + now.position.x - was.position.x, y: lane.y + now.position.y - was.position.y };
  };
  if (behind?.size) {
    for (const n of graph.nodes) {
      const front = behind.get(n.id);
      if (!front || n.parentId || !fresh.has(n.id)) continue;
      const by = shiftOf(front);
      byId.set(n.id, { ...n, position: { x: n.position.x + by.x, y: n.position.y + by.y } });
    }
  }

  // Deepest parents first, so a lane has grown to hold its boxes before it is cleared among its own siblings.
  const depth = (id: string): number => {
    let d = 0;
    for (let p = byId.get(id)?.parentId; p && byId.has(p); p = byId.get(p)!.parentId) d++;
    return d;
  };
  const parents = [...siblings.keys()].sort((a, b) => (b ? depth(b) + 1 : 0) - (a ? depth(a) + 1 : 0));
  const grown = new Map<string, Growth>();
  // Boxes placed here rather than by hand: unpinned ones, ones moved below, and lanes that grew.
  const moved = new Set(fresh);
  const set = (id: string, position: { x: number; y: number }) => {
    byId.set(id, { ...byId.get(id)!, position });
    moved.add(id);
  };

  for (const parent of parents) {
    const kids = siblings.get(parent)!;
    // A lane that grew pushes its siblings below it down, and those to its right across, by as much.
    for (const id of kids) {
      const g = grown.get(id);
      if (!g) continue;
      const lane = rectOfNode(byId.get(id)!);
      for (const other of kids) {
        if (other === id) continue;
        const o = byId.get(other)!.position;
        const r = rectOfNode(byId.get(other)!);
        if (g.dh && r.y >= g.bottom && r.x < lane.x + lane.width && lane.x < r.x + r.width) set(other, { x: o.x, y: o.y + g.dh });
        else if (g.dw && r.x >= g.right && r.y < g.bottom && lane.y < r.y + r.height) set(other, { x: o.x + g.dw, y: o.y });
      }
    }
    // Unpinned boxes move down until they are clear of the siblings placed so far.
    const settled = kids.filter((id) => !fresh.has(id)).map((id) => rectOfNode(byId.get(id)!));
    if (settled.length) {
      for (const id of kids) {
        if (!fresh.has(id)) continue;
        const n = byId.get(id)!;
        let r = rectOfNode(n);
        for (let moved = true; moved; ) {
          moved = false;
          for (const p of settled) {
            if (overlaps(r, p)) {
              r = { ...r, y: p.y + p.height + GAP };
              moved = true;
            }
          }
        }
        if (r.y !== n.position.y) set(id, { x: n.position.x, y: r.y });
        settled.push(r);
      }
    }
    // A lane grows to hold the boxes placed here that stick out of it, with its usual room around them. Boxes
    // placed by hand are left alone: a drag already grew their lane, and box sizes are only estimated here
    // (rectOf), so a box right on the edge would look as if it stuck out. A lane that fits keeps its size.
    const lane = parent ? byId.get(parent)! : null;
    if (lane?.type === "lane" && lane.width && lane.height) {
      const pad = (lane.parentId ? LANE_PADDING.nested : LANE_PADDING.lane).side;
      const rects = kids.filter((id) => moved.has(id)).map((id) => rectOfNode(byId.get(id)!));
      const out = (edge: number, size: number) => (edge > size + EDGE ? edge + pad : size);
      const width = Math.max(lane.width, ...rects.map((r) => out(r.x + r.width, lane.width!)));
      const height = Math.max(lane.height, ...rects.map((r) => out(r.y + r.height, lane.height!)));
      if (width > lane.width || height > lane.height) {
        grown.set(parent, { right: lane.position.x + lane.width, bottom: lane.position.y + lane.height, dw: width - lane.width, dh: height - lane.height });
        byId.set(parent, { ...lane, width, height });
        moved.add(parent);
      }
    }
  }
  const nodes = graph.nodes.map((n) => byId.get(n.id)!);

  let out: Graph = { ...graph, nodes };
  // A routed page frames its boxes: recompute from where they are now, with the room for the zoom buttons.
  if (graph.bounds) {
    const rects = nodes.filter((n) => !n.parentId).map(rectOfNode);
    if (rects.length) {
      const x = Math.min(...rects.map((r) => r.x));
      const y = Math.min(...rects.map((r) => r.y));
      out = { ...out, bounds: { x: x - CONTROLS_ROOM, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x + CONTROLS_ROOM, height: Math.max(...rects.map((r) => r.y + r.height)) - y } };
    }
  }
  const added = seen ? [...fresh].filter((id) => !seen.has(id)) : [];
  return { graph: out, added, dropped };
}

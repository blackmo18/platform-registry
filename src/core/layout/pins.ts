import { z } from "zod";
import type { Graph, GraphNode } from "../graph/types";
import { fnv1a, stableStringify } from "../model/fingerprint";
import { CONTROLS_ROOM } from "./dagre";
import { rectOf } from "./sizes";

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
/** The file `layouts/<page>.json`. `seen` is every node id the page had when the layout was made. */
export const LayoutSchema = z.strictObject({ version: z.literal(1), page: z.string().min(1), pins: PinsSchema, seen: SeenSchema.optional() });
export type Layout = z.infer<typeof LayoutSchema>;

/** Changes when any pin changes, whatever the key order. Tells a draft whether the saved layout moved under it. */
export const fingerprintOfPins = (pins: Pins) => fnv1a(stableStringify(pins));

/** Space kept between a nudged box and the pinned box it was moved clear of. */
const GAP = 40;

const rectOfNode = (n: GraphNode) => ({ ...rectOf(n.position, n.data.big), ...(n.width ? { width: n.width } : {}), ...(n.height ? { height: n.height } : {}) });

/**
 * Puts pinned nodes where they were saved. Unpinned nodes keep their automatic place, except top-level
 * ones that would land on a pinned box, which move below it. `seen` is every node id the page had when the
 * layout was made: `added` lists unpinned nodes not in it (new since then; a folded branch is in it, so it is
 * not new). `dropped` lists pins whose node is gone or has a new parent.
 * Linear in the number of nodes; the same graph comes back when there is nothing to apply.
 */
export function applyPins(graph: Graph, pins: Pins | null, seen?: ReadonlySet<string>): { graph: Graph; added: string[]; dropped: string[] } {
  if (!pins || !Object.keys(pins).length) return { graph, added: [], dropped: [] };
  const ids = new Map(graph.nodes.map((n) => [n.id, n]));
  const dropped = Object.keys(pins).filter((id) => {
    const n = ids.get(id);
    return !n || pins[id].parent !== n.parentId;
  });
  const gone = new Set(dropped);
  const fresh = new Set<string>();

  const placed = graph.nodes.map((n): GraphNode => {
    const pin = pins[n.id];
    if (!pin || gone.has(n.id)) {
      fresh.add(n.id);
      return n;
    }
    return { ...n, position: { x: pin.x, y: pin.y }, ...(n.type === "lane" && pin.w ? { width: pin.w } : {}), ...(n.type === "lane" && pin.h ? { height: pin.h } : {}) };
  });

  // New top-level boxes may land on pinned ones: move each below whatever it overlaps, until it is clear.
  const pinnedBoxes = placed.filter((n) => !n.parentId && pins[n.id] && !gone.has(n.id)).map(rectOfNode);
  const nodes = pinnedBoxes.length
    ? placed.map((n) => {
        if (n.parentId || !fresh.has(n.id)) return n;
        let r = rectOfNode(n);
        let y = n.position.y;
        for (let moved = true; moved; ) {
          moved = false;
          for (const p of pinnedBoxes) {
            if (r.x < p.x + p.width && p.x < r.x + r.width && y < p.y + p.height && p.y < y + r.height) {
              y = p.y + p.height + GAP;
              r = { ...r, y };
              moved = true;
            }
          }
        }
        return y === n.position.y ? n : { ...n, position: { ...n.position, y } };
      })
    : placed;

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

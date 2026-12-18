import { describe, expect, it } from "vitest";
import type { Graph, GraphNode } from "@/core/graph/types";
import { applyPins, fingerprintOfPins, LayoutSchema, PinsSchema } from "@/core/layout/pins";
import { BOX, rectOf } from "@/core/layout/sizes";

const info = { variant: "function", title: "t" } as const;
const box = (id: string, x: number, y: number, parentId?: string): GraphNode => ({ id, type: "box", position: { x, y }, ...(parentId ? { parentId } : {}), data: { variant: "function", label: id, info } });
const lane = (id: string, x: number, y: number, width = 400, height = 300): GraphNode => ({ id, type: "lane", position: { x, y }, width, height, data: { variant: "library", label: id, info } });
const graph = (nodes: GraphNode[], extra: Partial<Graph> = {}): Graph => ({ nodes, edges: [], ...extra });
const at = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)!;

describe("applyPins", () => {
  it("returns the same graph for null or empty pins", () => {
    const g = graph([box("a", 0, 0)]);
    expect(applyPins(g, null, new Set())).toEqual({ graph: g, added: [], dropped: [] });
    expect(applyPins(g, null).graph).toBe(g);
    expect(applyPins(g, {}).graph).toBe(g);
  });

  it("moves pinned nodes, resizes lanes and lists the unpinned ones as added", () => {
    const g = graph([lane("l", 0, 0), box("a", 10, 10, "l"), box("b", 900, 900)]);
    const r = applyPins(g, { l: { x: 50, y: 60, w: 500, h: 350 }, a: { x: 20, y: 30, parent: "l" } }, new Set(["l", "a"]));
    expect(at(r.graph, "l")).toMatchObject({ position: { x: 50, y: 60 }, width: 500, height: 350 });
    expect(at(r.graph, "a").position).toEqual({ x: 20, y: 30 });
    expect(at(r.graph, "b").position).toEqual({ x: 900, y: 900 });
    expect(r.added).toEqual(["b"]);
    expect(r.dropped).toEqual([]);
    expect(at(g, "l").position).toEqual({ x: 0, y: 0 }); // input untouched
  });

  it("drops pins for missing nodes and for a changed parent", () => {
    const g = graph([lane("l", 0, 0), box("a", 10, 10, "l"), box("b", 5, 5)]);
    const r = applyPins(g, { gone: { x: 1, y: 1 }, a: { x: 99, y: 99 }, b: { x: 7, y: 7, parent: "l" } });
    expect(r.dropped.sort()).toEqual(["a", "b", "gone"]);
    expect(at(r.graph, "a").position).toEqual({ x: 10, y: 10 });
    expect(at(r.graph, "b").position).toEqual({ x: 5, y: 5 });
    expect(r.added).toEqual([]); // no `seen`: nothing is called new
  });

  it("calls an unpinned node new only when it is not in `seen`", () => {
    const g = graph([box("pinned", 0, 0), box("folded", 500, 0), box("fresh", 900, 0)]);
    const r = applyPins(g, { pinned: { x: 0, y: 0 } }, new Set(["pinned", "folded"]));
    expect(r.added).toEqual(["fresh"]);
    expect(at(r.graph, "folded").position).toEqual({ x: 500, y: 0 }); // seen but unpinned: keeps its automatic place
  });

  it("nudges unpinned boxes clear of pinned ones even when they are not new", () => {
    const g = graph([box("pinned", 0, 0), box("old", 0, 0)]);
    const r = applyPins(g, { pinned: { x: 0, y: 0 } }, new Set(["pinned", "old"]));
    expect(r.added).toEqual([]);
    expect(at(r.graph, "old").position.y).toBeGreaterThan(BOX.h);
  });

  it("moves a new top-level box clear of a pinned one, repeatedly", () => {
    const g = graph([box("pinned", 0, 0), box("pinned2", 0, BOX.h + 40), box("fresh", 0, 0)]);
    const r = applyPins(g, { pinned: { x: 0, y: 0 }, pinned2: { x: 0, y: BOX.h + 40 } });
    const f = rectOf(at(r.graph, "fresh").position);
    for (const id of ["pinned", "pinned2"]) {
      const p = rectOf(at(r.graph, id).position);
      expect(f.y >= p.y + p.height || f.y + f.height <= p.y).toBe(true);
    }
    expect(at(r.graph, "fresh").position.y).toBeGreaterThan(BOX.h * 2);
  });

  it("leaves a new box alone when it overlaps nothing, and never moves children", () => {
    const g = graph([box("pinned", 0, 0), box("far", 1000, 0), lane("l", 0, 0), box("kid", 0, 0, "l")]);
    const r = applyPins(g, { pinned: { x: 0, y: 0 } });
    expect(at(r.graph, "far").position).toEqual({ x: 1000, y: 0 });
    expect(at(r.graph, "kid").position).toEqual({ x: 0, y: 0 });
    expect(at(r.graph, "l").position.y).toBeGreaterThan(0);
  });

  it("recomputes bounds of a routed graph from the boxes", () => {
    const g = graph([box("a", 0, 0), box("b", 300, 0)], { routed: true, bounds: { x: -999, y: -999, width: 5000, height: 5000 } });
    const r = applyPins(g, { a: { x: 100, y: 200 }, b: { x: 500, y: 400 } });
    expect(r.graph.bounds).toEqual({ x: 100 - 60, y: 200, width: 500 + BOX.w - 100 + 60, height: 400 + BOX.h - 200 });
  });

  it("does not invent bounds for an unrouted graph", () => {
    expect(applyPins(graph([box("a", 0, 0)]), { a: { x: 1, y: 2 } }).graph.bounds).toBeUndefined();
  });
});

describe("pins schema and fingerprint", () => {
  it("accepts a layout and rejects non-finite numbers and unknown keys", () => {
    expect(LayoutSchema.safeParse({ version: 1, page: "home", pins: { a: { x: 1, y: 2 } } }).success).toBe(true);
    expect(PinsSchema.safeParse({ a: { x: Number.POSITIVE_INFINITY, y: 0 } }).success).toBe(false);
    expect(PinsSchema.safeParse({ a: { x: 0, y: 0, z: 1 } }).success).toBe(false);
  });

  it("allows an optional list of seen ids, capped", () => {
    expect(LayoutSchema.safeParse({ version: 1, page: "home", pins: {}, seen: ["a"] }).success).toBe(true);
    expect(LayoutSchema.safeParse({ version: 1, page: "home", pins: {}, seen: Array.from({ length: 2001 }, (_, i) => `n${i}`) }).success).toBe(false);
  });

  it("caps the number of pins", () => {
    const many = Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`n${i}`, { x: 0, y: 0 }]));
    expect(PinsSchema.safeParse(many).success).toBe(false);
  });

  it("fingerprints ignore key order", () => {
    expect(fingerprintOfPins({ a: { x: 1, y: 2 }, b: { x: 3, y: 4 } })).toBe(fingerprintOfPins({ b: { y: 4, x: 3 }, a: { y: 2, x: 1 } }));
    expect(fingerprintOfPins({ a: { x: 1, y: 2 } })).not.toBe(fingerprintOfPins({ a: { x: 1, y: 3 } }));
  });
});

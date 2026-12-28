import { describe, expect, it } from "vitest";
import type { Graph, GraphNode } from "@/core/graph/types";
import { applyPins, fingerprintOfLayout, LayoutSchema, PinsSchema } from "@/core/layout/pins";
import { BOX, LANE_PADDING, rectOf } from "@/core/layout/sizes";
import { layoutGraph } from "@/core/layout";
import { pageView, type Route } from "@/core/page";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadVariant } from "./helpers";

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

  it("leaves a new box alone when it overlaps nothing, nor a child with no pinned sibling", () => {
    const g = graph([box("pinned", 0, 0), box("far", 1000, 0), lane("l", 0, 0), box("kid", 0, 0, "l")]);
    const r = applyPins(g, { pinned: { x: 0, y: 0 } });
    expect(at(r.graph, "far").position).toEqual({ x: 1000, y: 0 });
    expect(at(r.graph, "kid").position).toEqual({ x: 0, y: 0 });
    expect(at(r.graph, "l").position.y).toBeGreaterThan(0);
  });

  it("moves a new box inside a pinned lane clear of its pinned siblings, and the lane grows to hold it", () => {
    const g = graph([lane("l", 0, 0, 400, 300), box("a", 22, 66, "l"), box("fresh", 22, 66, "l")]);
    const r = applyPins(g, { l: { x: 0, y: 0, w: 400, h: 200 }, a: { x: 22, y: 66, parent: "l" } });
    const y = at(r.graph, "fresh").position.y;
    expect(y).toBe(66 + BOX.h + 40);
    expect(at(r.graph, "l").height).toBe(y + BOX.h + LANE_PADDING.lane.side);
    expect(at(r.graph, "l").width).toBe(400); // wide enough already
  });

  it("does not put two new boxes on the same place when it moves one", () => {
    const g = graph([box("pinned", 0, 0), box("one", 0, 0), box("two", 0, BOX.h + 40)]);
    const r = applyPins(g, { pinned: { x: 0, y: 0 } });
    const one = rectOf(at(r.graph, "one").position), two = rectOf(at(r.graph, "two").position);
    expect(one.y + one.height <= two.y || two.y + two.height <= one.y).toBe(true);
  });

  it("moves siblings below a lane that grew down, and those to its right across, by as much", () => {
    const g = graph([lane("l", 0, 0, 400, 200), box("kid", 22, 300, "l"), box("below", 0, 300), box("right", 500, 50), box("aside", 900, 900)]);
    const pins = { l: { x: 0, y: 0, w: 400, h: 200 }, below: { x: 0, y: 260 }, right: { x: 500, y: 50 }, aside: { x: 900, y: 900 } };
    const r = applyPins(g, pins);
    const grew = at(r.graph, "l").height! - 200;
    expect(grew).toBe(300 + BOX.h + LANE_PADDING.lane.side - 200);
    expect(at(r.graph, "below").position).toEqual({ x: 0, y: 260 + grew });
    expect(at(r.graph, "right").position).toEqual({ x: 500, y: 50 }); // the lane did not grow wider
    expect(at(r.graph, "aside").position).toEqual({ x: 900, y: 900 }); // neither below nor beside it
  });

  it("moves siblings to the right of a lane that grew wider", () => {
    const g = graph([lane("l", 0, 0, 300, 300), box("kid", 400, 66, "l"), box("right", 340, 100), box("far-below", 340, 600)]);
    const r = applyPins(g, { l: { x: 0, y: 0, w: 300, h: 300 }, right: { x: 340, y: 100 }, "far-below": { x: 340, y: 600 } });
    const grew = at(r.graph, "l").width! - 300;
    expect(grew).toBe(400 + BOX.w + LANE_PADDING.lane.side - 300);
    expect(at(r.graph, "right").position).toEqual({ x: 340 + grew, y: 100 });
    expect(at(r.graph, "far-below").position).toEqual({ x: 340, y: 600 });
  });

  it("leaves a lane alone when only boxes placed by hand reach past it, as a drag leaves them", () => {
    // Steps on a feature page are shorter than rectOf assumes: a box dragged to the bottom edge looks as if it sticks out.
    const g = graph([lane("l", 0, 0, 264, 772), box("dragged", 22, 687.3, "l"), box("below", 0, 800)]);
    const pins = { l: { x: 0, y: 0, w: 264, h: 772 }, dragged: { x: 22, y: 687.3, parent: "l" }, below: { x: 0, y: 800 } };
    const r = applyPins(g, pins);
    expect(at(r.graph, "l").height).toBe(772);
    expect(at(r.graph, "below").position).toEqual({ x: 0, y: 800 });
  });

  it("grows a lane inside a lane, then the lane around it", () => {
    const inner: GraphNode = { ...lane("in", 14, 44, 250, 150), parentId: "out" };
    const g = graph([lane("out", 0, 0, 300, 220), inner, box("kid", 14, 200, "in")]);
    const r = applyPins(g, { out: { x: 0, y: 0, w: 300, h: 220 }, in: { x: 14, y: 44, w: 250, h: 150, parent: "out" } });
    const h = at(r.graph, "in").height!;
    expect(h).toBe(200 + BOX.h + LANE_PADDING.nested.side);
    expect(at(r.graph, "out").height).toBe(44 + h + LANE_PADDING.lane.side);
  });

  it("keeps the School platform page clear when two services are added after it was saved", async () => {
    const route: Route = { view: "platform", platform: "school" };
    const build = async (edit: (dir: string) => Promise<void>) => layoutGraph(pageView(await loadVariant(edit), route)!.graph!);
    const before = await build(async () => {});
    const pins = Object.fromEntries(before.nodes.map((n) => [n.id, { x: n.position.x, y: n.position.y, ...(n.type === "lane" ? { w: n.width!, h: n.height! } : {}), ...(n.parentId ? { parent: n.parentId } : {}) }]));
    const after = await build(async (dir) => {
      for (const id of ["timetable", "grades"]) {
        await mkdir(path.join(dir, "platforms/school/services", id), { recursive: true });
        const yaml = `apiVersion: registry/v1\nkind: service\nid: ${id}\nversion: 1.0.0\nname: ${id} Service\ncode: SVC-SCH-${id.slice(0, 3).toUpperCase()}\nfacing: client\nowner: School data team\nruntime: Go 1.23\nrepo: x\ndescription: ${id}.\nuses:\n  - to: schools\n    how: read\n`;
        await writeFile(path.join(dir, "platforms/school/services", id, "service.yaml"), yaml);
      }
    });
    const r = applyPins(after, pins, new Set(Object.keys(pins)));
    expect(r.added.sort()).toEqual(["service:school/grades", "service:school/timetable"]);
    const kids = (parent?: string) => r.graph.nodes.filter((n) => n.parentId === parent).map((n) => ({ id: n.id, ...(n.type === "lane" ? { x: n.position.x, y: n.position.y, width: n.width!, height: n.height! } : rectOf(n.position, n.data.big)) }));
    for (const parent of [undefined, ...r.graph.nodes.filter((n) => n.type === "lane").map((n) => n.id)]) {
      const rs = kids(parent);
      for (let i = 0; i < rs.length; i++)
        for (let j = i + 1; j < rs.length; j++) {
          const [a, b] = [rs[i], rs[j]];
          expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `${a.id} on ${b.id}`).toBe(false);
        }
      const l = parent ? at(r.graph, parent) : null;
      for (const k of l ? rs : []) expect(k.y + k.height <= l!.height! && k.x + k.width <= l!.width!, `${k.id} outside ${parent}`).toBe(true);
    }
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
    expect(fingerprintOfLayout({ a: { x: 1, y: 2 }, b: { x: 3, y: 4 } })).toBe(fingerprintOfLayout({ b: { y: 4, x: 3 }, a: { y: 2, x: 1 } }));
    expect(fingerprintOfLayout({ a: { x: 1, y: 2 } })).not.toBe(fingerprintOfLayout({ a: { x: 1, y: 3 } }));
  });
});

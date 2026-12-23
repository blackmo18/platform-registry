import { describe, expect, it } from "vitest";
import { freeSpot, pushApart } from "@/core/layout/collide";

const r = (x: number, y: number, width = 100, height = 50) => ({ x, y, width, height });

describe("freeSpot: a box dropped on another", () => {
  it("leaves a box where it was dropped when it covers nothing, however close", () => {
    expect(freeSpot(r(101, 0), [r(0, 0)])).toEqual({ x: 101, y: 0 });
  });
  it("moves it the shortest way clear, keeping a gap", () => {
    expect(freeSpot(r(10, 40), [r(0, 0)])).toEqual({ x: 10, y: 74 });
    expect(freeSpot(r(90, 5), [r(0, 0)])).toEqual({ x: 124, y: 5 });
  });
  it("does not move it onto a third box", () => {
    expect(freeSpot(r(10, 45), [r(0, 0), r(0, 90)])).toEqual({ x: 124, y: 45 });
  });
  it("stays inside its lane", () => {
    expect(freeSpot(r(10, 40), [r(0, 0)], r(0, 0, 300, 100))).toEqual({ x: 124, y: 40 });
  });
  it("gives up the gap before it gives up, and says so when nothing is free", () => {
    expect(freeSpot(r(10, 0), [r(0, 0)], r(0, 0, 200, 50))).toEqual({ x: 100, y: 0 });
    expect(freeSpot(r(10, 0), [r(0, 0)], r(0, 0, 90, 50))).toBeNull();
  });
});

describe("pushApart: a dropped box and the ones it lands on give way", () => {
  const boxes = (o: Record<string, ReturnType<typeof r>>) => new Map(Object.entries(o));
  const covering = (all: Map<string, ReturnType<typeof r>>, moved: Map<string, { x: number; y: number }>) => {
    const now = [...all].map(([id, b]) => ({ ...b, ...moved.get(id) }));
    return now.filter((a, i) => now.slice(i + 1).some((b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5)).length;
  };
  it("moves nothing when the drop covers nothing, even if others already overlap", () => {
    expect(pushApart(boxes({ a: r(0, 0), b: r(101, 0), c: r(500, 0), d: r(510, 0) }), "b").size).toBe(0);
  });
  it("splits the way between the two, along the axis they overlap least", () => {
    expect(Object.fromEntries(pushApart(boxes({ a: r(0, 0), b: r(0, 40) }), "b"))).toEqual({ a: { x: 0, y: -17 }, b: { x: 0, y: 57 } });
  });
  it("pushes on to the next box, and leaves the rest alone", () => {
    const all = boxes({ a: r(0, 0), b: r(80, 0), c: r(185, 0), far: r(600, 0) });
    const moved = pushApart(all, "a");
    expect([...moved.keys()].sort()).toEqual(["a", "b", "c"]);
    expect(covering(all, moved)).toBe(0);
  });
  it("keeps boxes in their lane: one at the edge leaves the way to the other", () => {
    const all = boxes({ a: r(0, 0), b: r(80, 0) });
    expect(Object.fromEntries(pushApart(all, "b", r(0, 0, 400, 50)))).toEqual({ b: { x: 124, y: 0 } });
  });
  it("puts the box back when its lane has no room", () => {
    const all = boxes({ a: r(0, 0), b: r(60, 0) });
    expect(Object.fromEntries(pushApart(all, "b", r(0, 0, 160, 50), { x: 5, y: 6 }))).toEqual({ b: { x: 5, y: 6 } });
  });
  it("clears any drop in a crowded lane", () => {
    const all = (x: number, y: number) => boxes({ a: r(20, 20), b: r(180, 20), c: r(340, 20), d: r(20, 140), e: r(180, 140), drop: r(x, y) });
    for (let x = 0; x <= 400; x += 23) for (let y = 0; y <= 250; y += 17) expect(covering(all(x, y), pushApart(all(x, y), "drop", r(0, 0, 500, 300))), `${x},${y}`).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { freeSpot } from "@/core/layout/collide";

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

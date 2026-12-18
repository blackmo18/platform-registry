import { describe, expect, it } from "vitest";
import { draftKey, mergePins, parseDraft } from "@/ui/state/layouts";

describe("layout drafts", () => {
  it("keys each page apart", () => {
    expect(draftKey("school/roster")).toBe("platform-registry-layout:school/roster");
  });
  it("parses a valid draft and rejects anything else", () => {
    const d = { pins: { a: { x: 1, y: 2 } }, seen: ["a"], base: null };
    expect(parseDraft(JSON.stringify(d))).toEqual(d);
    expect(parseDraft(JSON.stringify({ ...d, auto: true }))?.auto).toBe(true);
    for (const bad of [null, "", "{nope", "[]", JSON.stringify({ ...d, base: 3 }), JSON.stringify({ ...d, pins: { a: { x: "1", y: 2 } } }), JSON.stringify({ ...d, extra: 1 })]) expect(parseDraft(bad), String(bad)).toBeNull();
  });
  it("merges a drop over earlier pins and forgets ids the page no longer has", () => {
    const merged = mergePins({ a: { x: 1, y: 1 }, hidden: { x: 5, y: 5 }, gone: { x: 9, y: 9 } }, { a: { x: 2, y: 2 }, b: { x: 3, y: 3 } }, new Set(["a", "b", "hidden"]));
    expect(merged).toEqual({ a: { x: 2, y: 2 }, hidden: { x: 5, y: 5 }, b: { x: 3, y: 3 } });
    expect(mergePins(null, { a: { x: 0, y: 0 } }, new Set(["a"]))).toEqual({ a: { x: 0, y: 0 } });
  });
});

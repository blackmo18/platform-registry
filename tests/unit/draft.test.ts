import { describe, expect, it } from "vitest";
import { closedWith, foldsOf } from "@/core/layout/folds";
import { fingerprintOfLayout } from "@/core/layout/pins";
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
  it("keeps only the folds that differ from how the page starts", () => {
    const all = new Set(["platform", "service", "entry"]);
    const start = ["platform", "service"];
    expect(foldsOf(start, new Set(start), all)).toBeUndefined();
    const folds = foldsOf(start, new Set(["service", "entry", "gone"]), all);
    expect(folds).toEqual({ platform: true, entry: false });
    expect([...closedWith(start, folds)].sort()).toEqual(["entry", "service"]);
    expect(parseDraft(JSON.stringify({ pins: {}, folds, seen: [], auto: true, base: null }))?.folds).toEqual(folds);
  });
  it("changes the fingerprint with the folds, and not when there are none", () => {
    expect(fingerprintOfLayout({}, { a: true })).not.toBe(fingerprintOfLayout({}, { a: false }));
    expect(fingerprintOfLayout({}, {})).toBe(fingerprintOfLayout({}));
  });
  it("merges a drop over earlier pins and forgets ids the page no longer has", () => {
    const merged = mergePins({ a: { x: 1, y: 1 }, hidden: { x: 5, y: 5 }, gone: { x: 9, y: 9 } }, { a: { x: 2, y: 2 }, b: { x: 3, y: 3 } }, new Set(["a", "b", "hidden"]));
    expect(merged).toEqual({ a: { x: 2, y: 2 }, hidden: { x: 5, y: 5 }, b: { x: 3, y: 3 } });
    expect(mergePins(null, { a: { x: 0, y: 0 } }, new Set(["a"]))).toEqual({ a: { x: 0, y: 0 } });
  });
});

import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ArchitectureLoader } from "@/core/model/load";
import { checkLayouts, layoutKeyOk, layoutPath, readLayoutFile, writeLayoutFile } from "@/server/layout-files";
import { SAMPLE } from "./helpers";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "layouts-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("layout keys", () => {
  it("accepts home and entity addresses", () => {
    for (const k of ["home", "school", "school/roster", "school/roster/enroll", "school/roster/fn/map-it", "lib/shared/validate-uuid", "school/lib/rules/x"])
      expect(layoutKeyOk(k), k).toBe(true);
  });
  it("rejects anything that could leave the folder or isn't an address", () => {
    for (const k of ["../x", "a/../../b", "/etc/passwd", "C:\\x", "Upper", "a/B", "a//b", "a/", "", ".", "a/./b", "a.json"])
      expect(layoutKeyOk(k), k).toBe(false);
    expect(() => layoutPath(dir, "../x")).toThrow();
    expect(() => layoutPath(dir, "/abs")).toThrow();
  });
  it("puts a key's file under the folder", () => {
    expect(layoutPath(dir, "school/roster")).toBe(path.join(dir, "school", "roster.json"));
  });
});

describe("checkLayouts, for npm run check", () => {
  it("takes every page's layout, and names a file that is invalid, misplaced or left behind by a rename", async () => {
    const { model } = await new ArchitectureLoader(SAMPLE).load();
    for (const k of ["home", "home/with/fees", "school", "school/roster", "school/roster/enroll", "lib/shared/validate-uuid"]) await writeLayoutFile(dir, k, { a: { x: 0, y: 0 } });
    expect(await checkLayouts(dir, model)).toEqual([]);
    expect(await checkLayouts(path.join(dir, "nowhere"), model)).toEqual([]);
    await writeLayoutFile(dir, "school/gone", { a: { x: 0, y: 0 } });
    await writeFile(path.join(dir, "broken.json"), "{");
    await writeFile(path.join(dir, "fees.json"), '{ "version": 2, "page": "fees", "pins": {} }');
    await writeFile(path.join(dir, "notify.json"), '{ "version": 1, "page": "school", "pins": {} }');
    const found = await checkLayouts(dir, model);
    expect(found.map((d) => [d.file, d.severity, d.message.slice(0, 22)])).toEqual([
      ["broken.json", "warning", "Not valid JSON, so the"],
      ["fees.json", "warning", "Not a saved layout, so"],
      ["notify.json", "warning", 'It is for page "school'],
      ["school/gone.json", "warning", 'No page "school/gone" '],
    ]);
  });
});

describe("layout files", () => {
  it("round-trips pins, sorted, pretty and newline-terminated", async () => {
    const pins = { "z:b": { x: 1, y: 2 }, "a:a": { x: 3, y: 4, w: 5, h: 6, parent: "p" } };
    await writeLayoutFile(dir, "school/roster", pins, ["z:b", "a:a", "c:c"]);
    expect(await readLayoutFile(dir, "school/roster")).toEqual({ pins, seen: ["a:a", "c:c", "z:b"] });
    const text = await readFile(path.join(dir, "school", "roster.json"), "utf8");
    expect(text.endsWith("}\n")).toBe(true);
    expect(text.indexOf("a:a")).toBeLessThan(text.indexOf("z:b"));
    expect(text).toContain('\n  "version": 1');
  });
  it("deletes on null, and null on a missing file is fine", async () => {
    await writeLayoutFile(dir, "home", { a: { x: 0, y: 0 } });
    await writeLayoutFile(dir, "home", null);
    await expect(stat(path.join(dir, "home.json"))).rejects.toThrow();
    await expect(writeLayoutFile(dir, "home", null)).resolves.toBeUndefined();
    expect(await readLayoutFile(dir, "home")).toBeNull();
  });
  it("round-trips pins without seen", async () => {
    await writeLayoutFile(dir, "home", { a: { x: 1, y: 2 } });
    expect(await readLayoutFile(dir, "home")).toEqual({ pins: { a: { x: 1, y: 2 } } });
  });
  it("round-trips what is opened and folded, and leaves it out when nothing is", async () => {
    await writeLayoutFile(dir, "home", {}, ["a", "b"], { b: true, a: false });
    expect(await readLayoutFile(dir, "home")).toEqual({ pins: {}, folds: { a: false, b: true }, seen: ["a", "b"] });
    await writeLayoutFile(dir, "home", {}, [], {});
    expect(await readFile(path.join(dir, "home.json"), "utf8")).not.toContain("folds");
  });
  it("returns null for an invalid file, or one made for another page", async () => {
    await writeLayoutFile(dir, "home", { a: { x: 0, y: 0 } });
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path.join(dir, "home.json"), "{ nope");
    expect(await readLayoutFile(dir, "home")).toBeNull();
    await writeFile(path.join(dir, "home.json"), JSON.stringify({ version: 1, page: "other", pins: {} }));
    expect(await readLayoutFile(dir, "home")).toBeNull();
  });
  it("refuses to write for a bad key", async () => {
    await expect(writeLayoutFile(dir, "../x", {})).rejects.toThrow();
    expect(await readLayoutFile(dir, "../x")).toBeNull();
  });
});

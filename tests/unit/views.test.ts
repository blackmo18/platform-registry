import { beforeAll, describe, expect, it } from "vitest";
import type { Graph } from "@/core/graph/types";
import { layoutGraph } from "@/core/layout/elk";
import { layoutFeatureTree } from "@/core/layout/tree";
import { ArchitectureLoader } from "@/core/model/load";
import type { Model } from "@/core/model/types";
import { pageView, type Route } from "@/core/page";
import { SAMPLE } from "./helpers";

const TYPES = new Set(["platform", "service", "feature", "client", "library", "fn", "dep", "event", "missing", "group", "process", "call", "api", "input", "output"]);
let m: Model;
beforeAll(async () => {
  m = (await new ArchitectureLoader(SAMPLE).load()).model;
});

function routes(model: Model): Route[] {
  const out: Route[] = [{ view: "home" }];
  for (const e of Object.values(model.entities)) {
    const p = e.address.split("/");
    if (e.kind === "platform") out.push({ view: "platform", platform: e.id });
    if (e.kind === "service") out.push({ view: "service", platform: p[0], service: p[1] });
    if (e.kind === "feature") out.push({ view: "feature", platform: p[0], service: p[1], feature: p[2] });
    if (e.kind === "function") out.push(p[0] === "lib" ? { view: "function", owner: `lib/${p[1]}`, fn: p[2] } : { view: "function", owner: `${p[0]}/${p[1]}`, fn: p[3] });
  }
  return out;
}

const graphOf = (r: Route): Graph => {
  const page = pageView(m, r)!;
  return page.tree ? layoutFeatureTree(page.tree, new Set()) : page.graph!;
};

describe("views", () => {
  it("builds every page, with unique, typed node ids and edges between existing nodes", () => {
    for (const r of routes(m)) {
      const g = graphOf(r);
      const ids = g.nodes.map((n) => n.id);
      expect(new Set(ids).size, JSON.stringify(r)).toBe(ids.length);
      for (const id of ids) expect(TYPES.has(id.split(":")[0]), id).toBe(true);
      for (const e of g.edges) expect(ids.includes(e.source) && ids.includes(e.target), e.id).toBe(true);
    }
  });

  it("returns null for addresses that name nothing", () => {
    expect(pageView(m, { view: "platform", platform: "nope" })).toBeNull();
    expect(pageView(m, { view: "feature", platform: "school", service: "roster", feature: "nope" })).toBeNull();
  });

  it("gives feature steps stable ids, accepts legacy hashes and lights what a step calls", () => {
    const g = graphOf({ view: "feature", platform: "school", service: "roster", feature: "enroll" });
    expect(g.nodes.some((n) => n.id === "process:check-school")).toBe(true);
    expect(g.aliases?.["process_2_check-school"]).toBe("process:check-school");
    expect(g.aliases?.["process_2_check_school"]).toBe("process:check-school");
    expect(g.focus?.["process:check-school"]).toEqual(expect.arrayContaining(["call:check-school:schools", "dep:school/schools"]));
    expect(g.focus?.["process:save-enrollment"]).toContain("dep:school/res/roster-db");
  });

  it("marks essential functions on every view that shows them", () => {
    const g = graphOf({ view: "feature", platform: "school", service: "roster", feature: "enroll" });
    expect(g.nodes.find((n) => n.id === "fn:lib/shared/validate-uuid")?.data.essential).toBe(true);
    expect(g.nodes.find((n) => n.id === "call:validate-input:validate-uuid")?.data.star).toBe(true);
  });

  it("folds a branch without changing the other branches' ids", () => {
    const spec = pageView(m, { view: "feature", platform: "school", service: "roster", feature: "enroll" })!.tree!;
    const open = layoutFeatureTree(spec, new Set());
    const folded = layoutFeatureTree(spec, new Set(["output"]));
    expect(folded.nodes.some((n) => n.id === "output:fields")).toBe(false);
    expect(folded.nodes.find((n) => n.id === "output")?.data.open).toBe(false);
    expect(folded.nodes.length).toBe(open.nodes.length - 1);
  });

  it("lays out platform lanes with every box inside its lane", async () => {
    const g = await layoutGraph(graphOf({ view: "platform", platform: "school" }));
    const lanes = new Map(g.nodes.filter((n) => n.type === "lane").map((n) => [n.id, n]));
    expect(lanes.size).toBeGreaterThan(2);
    for (const n of g.nodes.filter((x) => x.parentId)) {
      const lane = lanes.get(n.parentId!)!;
      expect(n.position.x).toBeGreaterThanOrEqual(0);
      expect(n.position.x).toBeLessThan(lane.width!);
    }
  });
});

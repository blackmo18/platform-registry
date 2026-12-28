import { beforeAll, describe, expect, it } from "vitest";
import { libraryOf } from "@/core/address";
import type { Graph, NodeData } from "@/core/graph/types";
import { layoutGraph } from "@/core/layout";
import { labelSize, placeLabels } from "@/core/layout/labels";
import { routeLines, type Point, type Rect } from "@/core/layout/route";
import { BOX, rectOf } from "@/core/layout/sizes";
import { layoutFeatureTree, pillRows, SIZE, stepHeight, titleLines } from "@/core/layout/tree";
import { ArchitectureLoader } from "@/core/model/load";
import type { Model } from "@/core/model/types";
import { pageView, type Route } from "@/core/page";
import { highlightFor } from "@/ui/state/highlight";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

/** A box of process steps, not a box of functions of one level. */
const isStepBox = (n: Graph["nodes"][number]) => n.type === "lane" && !/^group:(calls|deps)-/.test(n.id);

const TYPES = new Set(["platform", "service", "feature", "client", "library", "fn", "dep", "event", "missing", "group", "process", "uses", "api", "caller", "input", "output"]);
let m: Model;
beforeAll(async () => {
  m = (await new ArchitectureLoader(SAMPLE).load()).model;
});

function routes(model: Model): Route[] {
  const out: Route[] = [{ view: "home" }];
  const ids = model.platforms;
  for (const only of [false, true]) out.push(...ids.map((p): Route => ({ view: "home", filter: { platforms: [p], only } })), { view: "home", filter: { platforms: [...ids], only } }, { view: "home", filter: { platforms: ids.slice(0, 2), only } });
  for (const e of Object.values(model.entities)) {
    const p = e.address.split("/");
    if (e.kind === "platform") out.push({ view: "platform", platform: e.id });
    if (e.kind === "service") out.push({ view: "service", platform: p[0], service: p[1] });
    if (e.kind === "feature") out.push({ view: "feature", platform: p[0], service: p[1], feature: p[2] });
    if (e.kind === "function") out.push({ view: "function", owner: libraryOf(e.address) ?? `${p[0]}/${p[1]}`, fn: p[p.length - 1] });
  }
  return out;
}

const graphFor = (model: Model, r: Route): Graph => {
  const page = pageView(model, r)!;
  return page.tree ? layoutFeatureTree(page.tree, new Set(page.tree.process.folded)) : page.graph!;
};
const graphOf = (r: Route): Graph => graphFor(m, r);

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
    expect(g.focus?.["process:check-school"]).toEqual(expect.arrayContaining(["uses:school/schools", "dep:school/schools"]));
    // Old links to a single call still open the one card for its dependency.
    expect(g.aliases?.["call:check-school:schools"]).toBe("uses:school/schools");
    expect(g.focus?.["process:save-enrollment"]).toContain("dep:school/res/roster-db");
  });

  it("marks essential functions on every view that shows them", () => {
    const g = graphOf({ view: "feature", platform: "school", service: "roster", feature: "enroll" });
    expect(g.nodes.find((n) => n.id === "fn:lib/shared/validate-uuid")?.data.essential).toBe(true);
    expect(g.nodes.find((n) => n.id === "uses:lib/shared/validate-uuid")?.data.star).toBe(true);
  });

  it("folds a branch without changing the other branches' ids", () => {
    const spec = pageView(m, { view: "feature", platform: "school", service: "roster", feature: "enroll" })!.tree!;
    const open = layoutFeatureTree(spec, new Set());
    const folded = layoutFeatureTree(spec, new Set(["api"]));
    expect(folded.nodes.some((n) => n.id === "api:endpoint" || n.id === "output:fields")).toBe(false);
    expect(folded.nodes.find((n) => n.id === "api")?.data.open).toBe(false);
    // The endpoint, its request, response, errors and side effects.
    expect(folded.nodes.length).toBe(open.nodes.length - 5);
    expect(folded.nodes.find((n) => n.id === "group:deps")?.position).toBeDefined();
  });

  it("hangs the request, response, errors and side effects off the endpoint", () => {
    const spec = pageView(m, { view: "feature", platform: "school", service: "roster", feature: "enroll" })!.tree!;
    const g = layoutFeatureTree(spec, new Set());
    const from = (id: string) => g.edges.filter((e) => e.source === id).map((e) => e.target).sort();
    expect(from("api")).toEqual(["api:endpoint"]);
    expect(from("api:endpoint")).toEqual(["api:emits", "api:errors", "input:fields", "output:fields"]);
    expect(g.nodes.some((n) => n.id === "input" || n.id === "output")).toBe(false);
    const box = (id: string) => g.nodes.find((n) => n.id === id)!.position;
    expect(box("input:fields").x).toBeLessThan(box("api:endpoint").x);
    expect(box("output:fields").y).toBeGreaterThan(box("input:fields").y);
  });

  it("lights an unbroken path to the feature from every node of every feature page", () => {
    const broken: string[] = [];
    for (const r of routes(m).filter((r) => r.view === "feature")) {
      const g = graphOf(r);
      for (const n of g.nodes.filter((n) => n.type !== "lane" || n.data.selectable)) {
        const { keep, lit } = highlightFor(g, n.id, null);
        // Walk lit lines from the selection; a step is also joined to the box it sits in.
        const links = [
          ...g.edges.filter((e) => lit!.has(e.id)).map((e) => [e.source, e.target]),
          ...g.nodes.filter((x) => x.parentId && keep!.has(x.id) && keep!.has(x.parentId)).map((x) => [x.id, x.parentId!]),
        ];
        const seen = new Set([n.id]);
        for (const id of seen) for (const [a, b] of links) if (a === id) seen.add(b); else if (b === id) seen.add(a);
        if (!seen.has(g.root!)) broken.push(`${JSON.stringify(r)} ${n.id}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it("draws every step at a set height, spaced evenly inside its box, whatever the browser's fonts", () => {
    const bad: string[] = [];
    for (const r of routes(m).filter((r) => r.view === "feature")) {
      const g = graphOf(r);
      const steps = g.nodes.filter((n) => n.id.startsWith("process:") && n.type === "box");
      for (const st of steps) if (st.height !== stepHeight(st.data) || st.data.titleLines !== titleLines(st.data)) bad.push(`${JSON.stringify(r)} ${st.id}: no set height`);
      for (const box of g.nodes.filter(isStepBox)) {
        const inside = steps.filter((st) => st.parentId === box.id).sort((a, b) => a.position.y - b.position.y);
        inside.slice(1).forEach((st, i) => {
          const gap = st.position.y - (inside[i].position.y + inside[i].height!);
          if (gap !== SIZE.row) bad.push(`${JSON.stringify(r)} ${inside[i].id} → ${st.id}: gap ${gap}`);
        });
        const last = inside.at(-1);
        if (last && last.position.y + last.height! > box.height!) bad.push(`${JSON.stringify(r)} ${last.id} pokes out of ${box.id}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("gives a long step title two lines and a group's pills rows of their own", () => {
    const data = (d: Partial<NodeData>) => ({ variant: "process", label: "", ...d }) as NodeData;
    const long = "5.1 Publish event - student topic";
    expect(stepHeight(data({ label: "4. Save student" }))).toBe(SIZE.cardH);
    expect(stepHeight(data({ label: long }))).toBe(SIZE.cardH + 20);
    expect(stepHeight(data({ label: `${long} ${"and more ".repeat(10)}` }))).toBe(SIZE.cardH + 20);
    expect(pillRows(data({}))).toBe(0);
    expect(pillRows(data({ emits: 2, ends: true }))).toBe(1);
    expect(pillRows(data({ emits: 3, parallel: true, async: true, final: "final" }))).toBe(2);
  });

  it("lights one contract box down to the feature without its siblings", () => {
    const spec = pageView(m, { view: "feature", platform: "school", service: "roster", feature: "enroll" })!.tree!;
    const g = layoutFeatureTree(spec, new Set());
    expect([...g.focus!["input:fields"]].sort()).toEqual([spec.root.id, "api", "api:endpoint", "input:fields"].sort());
  });

  it("boxes a feature's steps by group, Process into the first column", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "register" });
    const boxes = g.nodes.filter(isStepBox);
    expect(boxes.map((n) => n.data.label)).toEqual(["1. Input validation", "Get Additional Data", "2. Persistence and Response"]);
    // A group entered by a step's written link (Get Additional Data) is not numbered.
    // A group a step calls (Get Additional Data) is not numbered either. Among groups, a step in none (Add school
    // details, Reject duplicate) stands on its own. Process branches into the first column only: Input validation,
    // Add school details and Persistence and Response, which no written link reaches.
    expect(g.edges.filter((e) => e.source === "group:process").map((e) => e.target)).toEqual([boxes[0].id, "process:add-school-details", boxes[2].id]);
    const all = g.nodes.filter((n) => n.id.startsWith("process:"));
    expect(all.map((n) => n.parentId)).toEqual([boxes[0].id, boxes[0].id, undefined, boxes[1].id, boxes[1].id, boxes[2].id, boxes[2].id, boxes[2].id, undefined]);
    const steps = all.filter((n) => n.parentId);
    for (const n of steps) {
      const box = boxes.find((b) => b.id === n.parentId)!;
      expect(g.nodes.indexOf(box), "a box comes before its steps").toBeLessThan(g.nodes.indexOf(n));
      expect(n.position.x + BOX.w).toBeLessThanOrEqual(box.width!);
      expect(n.position.y + 86).toBeLessThanOrEqual(box.height!);
    }
    // Boxes in one column never overlap.
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) if (a.position.x === b.position.x) expect(Math.max(a.position.y, b.position.y)).toBeGreaterThan(Math.min(a.position.y + a.height!, b.position.y + b.height!));
    // Selecting a step, or Process itself, keeps the boxes' lines and steps lit.
    expect(g.focus?.["process:resolve-school"]).toContain(boxes[1].id);
    expect(g.focus?.["group:process"]).toEqual(expect.arrayContaining([...boxes.map((n) => n.id), ...steps.map((n) => n.id)]));
  });

  it.each(["register", "filter"])("stacks the steps of %s with one gap, its calls beside them in order", (feature) => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature });
    for (const box of g.nodes.filter(isStepBox)) {
      const ys = g.nodes.filter((n) => n.parentId === box.id).map((n) => n.position.y);
      for (const [i, y] of ys.slice(1).entries()) expect(y - ys[i], box.data.label).toBe(86 + 18);
    }
    for (const box of g.nodes.filter((n) => n.id.startsWith("group:calls-"))) {
      const ys = g.nodes.filter((n) => n.parentId === box.id).map((n) => n.position.y);
      for (const [i, y] of ys.slice(1).entries()) expect(y - ys[i], box.data.label).toBeGreaterThanOrEqual(86 + 14);
    }
    // Each column of calls is in step order with no overlap: lines from earlier steps never cross later ones.
    const loose = g.nodes.filter((n) => n.id.startsWith("uses:") && !n.parentId);
    for (const x of new Set(loose.map((n) => n.position.x))) {
      const col = loose.filter((n) => n.position.x === x);
      for (const [i, c] of col.slice(1).entries()) expect(c.position.y - col[i].position.y, c.id).toBeGreaterThanOrEqual(86 + 14);
    }
  });

  it("lets a group box be selected, lighting its steps and what they call", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "register" });
    const [first, second] = g.nodes.filter(isStepBox);
    expect([first.id, second.id]).toEqual(["group:steps-input-validation", "group:steps-get-additional-data"]);
    expect(second.data.selectable).toBe(true);
    const lit = g.focus![second.id];
    expect(lit).toEqual(expect.arrayContaining([second.id, "group:process", "process:resolve-school", "process:build-record", "uses:school/schools", "dep:school/schools"]));
    expect(lit).not.toContain("process:validate-input");
    // Add school details calls this box, so it stays lit.
    expect(lit).toContain("process:add-school-details");
    expect(first.id).toBe("group:steps-input-validation");
    expect(second.data.info.rows).toEqual(expect.arrayContaining([["Group id", "get-additional-data"]]));
    // Its steps are in the ladder, so there is no Steps row.
    expect(second.data.info.ladder!.steps!.map((st) => st.ref.label)).toEqual(["3.1 Resolve school", "3.2 Build record"]);
    expect(second.data.info.rows!.map(([k]) => k)).not.toContain("Steps");
  });

  it("boxes functions by level on both sides, lines ending on the function cards", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "register" });
    const kids = (box: string) => g.nodes.filter((n) => n.parentId === box).map((n) => n.id);
    expect(kids("group:calls-service")).toEqual(["uses:student/student/lib/student-rules/check-age", "uses:student/student/fn/build-student-record"]);
    expect(kids("group:calls-platform")).toEqual(["uses:student/lib/student-shared/school-day"]);
    expect(kids("group:deps-service").length).toBeGreaterThan(0);
    expect(kids("group:deps-service").every((id) => id.startsWith("fn:"))).toBe(true);
    expect(g.nodes.find((n) => n.id === "group:calls-service")?.data.reach).toBe("service");
    expect(g.nodes.filter((n) => n.id.startsWith("uses:") && n.parentId).every((n) => !n.data.reach)).toBe(true);
    expect(g.edges.some((e) => e.target.startsWith("group:calls-") || e.target.startsWith("group:deps-"))).toBe(false);
    expect(g.edges.some((e) => e.target === "uses:student/student/lib/student-rules/check-age")).toBe(true);
    expect(g.focus!["group:calls-service"]).toEqual(expect.arrayContaining(["process:validate-input", "uses:student/student/lib/student-rules/check-age"]));
    expect(g.focus!["process:validate-input"]).toContain("group:calls-service");
  });

  it("leaves the same space between every pair of neighbouring columns", () => {
    for (const feature of ["register", "filter", "find"]) {
      const g = graphOf({ view: "feature", platform: "student", service: "student", feature });
      const width = (n: Graph["nodes"][number]) => n.width ?? (n.id.startsWith("uses:") ? 310 : n.data.variant === "feature" ? 300 : /^group:(deps|process)$|^api$/.test(n.id) ? 170 : 220);
      // Outer extent of each column, from what is not inside a box.
      const spans = new Map<number, number>();
      for (const n of g.nodes.filter((n) => !n.parentId)) spans.set(n.position.x, Math.max(spans.get(n.position.x) ?? -Infinity, n.position.x + width(n)));
      const cols = [...spans].sort((a, b) => a[0] - b[0]);
      // Merge columns that overlap (a box and the loose cards beside it share a column).
      const merged: [number, number][] = [];
      for (const [l, r] of cols) {
        const last = merged.at(-1);
        if (last && l < last[1]) last[1] = Math.max(last[1], r);
        else merged.push([l, r]);
      }
      const gaps = merged.slice(1).map(([l], i) => l - merged[i][1]);
      expect(new Set(gaps), `${feature}: ${gaps.join(", ")}`).toEqual(new Set([120]));
    }
  });

  it("moves what a next: link reaches one column right, and draws only written links", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "register" });
    const links = g.edges.filter((e) => e.flow);
    expect(links.map((e) => [e.source, e.target, e.label, e.quiet])).toEqual([
      ["process:add-school-details", "group:steps-get-additional-data", undefined, true],
      ["process:check-duplicate", "process:reject-duplicate", "1 row", false],
      // The else arm goes to the item below it in the same column, which the order already shows: no line.
    ]);
    // Out of the sender's right, into the target's left; a box at its title.
    expect(links[0]).toMatchObject({ sourceHandle: "sr", targetHandle: "ftl" });
    // Dotted and coloured like dependency lines: by the kind of the step pointed at, or a box's first step.
    expect(links.map((e) => [e.animated, e.variant])).toEqual([[true, "integration"], [true, "response"]]);
    // Input validation → (check-duplicate) → Reject: columns 0, 1. Add school details → Get Additional Data: 0, 1.
    // Persistence has no written link in, so it stays in the first column.
    const x = (id: string) => g.nodes.find((n) => n.id === id)!.position.x;
    const step = 220 + 22 * 2 + 120;
    const first = x("group:steps-input-validation");
    expect(x("group:steps-get-additional-data") - first).toBe(step);
    expect(x("process:reject-duplicate") - 22 - first).toBe(step);
    expect(x("group:steps-persistence-and-response") - first).toBe(0);
    // Only the first column hangs off Process; the rest are reached by their links.
    expect(g.edges.filter((e) => e.source === "group:process").map((e) => e.target)).toEqual(["group:steps-input-validation", "process:add-school-details", "group:steps-persistence-and-response"]);
    // A link lands level with the step that sends it, or lower; every line runs left to right.
    const y = (id: string) => { const n = g.nodes.find((v) => v.id === id)!; const p = g.nodes.find((v) => v.id === n.parentId); return n.position.y + (p?.position.y ?? 0); };
    expect(y("group:steps-get-additional-data")).toBeGreaterThanOrEqual(y("process:add-school-details") + 43 - 30);
    for (const e of links) expect(x(e.target), e.id).toBeGreaterThan(x(e.source));
    // Features without next: stay in one column, as before.
    const filter = graphOf({ view: "feature", platform: "student", service: "student", feature: "filter" });
    expect(filter.edges.some((e) => e.flow)).toBe(false);
    expect(new Set(filter.nodes.filter(isStepBox).map((n) => n.position.x)).size).toBe(1);
  });

  it("draws no line for a fall-through or else to the item below it in the same column", async () => {
    const m = await loadVariant((d) => replaceIn(d, "platforms/student/services/student/features/register/v2/feature.yaml", "            - else -> add-school-details\n", ""));
    const g = graphFor(m, { view: "feature", platform: "student", service: "student", feature: "register" });
    expect(g.edges.filter((e) => e.flow && (e.label === "otherwise" || e.label === "else"))).toEqual([]);
    expect(g.edges.filter((e) => e.flow && e.target === "process:add-school-details")).toEqual([]);
    const x = (id: string) => g.nodes.find((n) => n.id === id)!.position.x;
    expect(x("process:add-school-details")).toBe(x("group:steps-input-validation") + 22);
  });

  it("still draws an else that goes to another column, labelled else", async () => {
    // Reject is not the item below Check duplicate in its column, so the else to it is drawn; a written
    // condition arm is always drawn.
    const m = await loadVariant((d) => replaceIn(d, "platforms/student/services/student/features/register/v2/feature.yaml",
      "            - 1 row -> reject-duplicate\n            - else -> add-school-details\n",
      "            - 0 rows -> add-school-details\n            - else -> reject-duplicate\n"));
    const g = graphFor(m, { view: "feature", platform: "student", service: "student", feature: "register" });
    expect(g.edges.filter((e) => e.flow && e.source === "process:check-duplicate").map((e) => [e.target, e.label])).toEqual([["process:add-school-details", "0 rows"], ["process:reject-duplicate", "else"]]);
  });

  it("hangs a function's parameters and returns off Signature, with no Endpoint box", () => {
    const g = graphOf({ view: "function", owner: "student/student", fn: "get-additional-data" });
    expect(g.nodes.find((n) => n.id === "api:endpoint")).toBeUndefined();
    const sig = g.nodes.find((n) => n.id === "api")!;
    expect(sig.data).toMatchObject({ label: "Signature" });
    expect(sig.data.info?.rows).toEqual([]);
    expect(sig.data.info?.description).toContain("getAdditionalData(validRequest)");
    const kids = g.edges.filter((e) => e.source === "api").map((e) => e.target);
    expect(kids).toEqual(["input:fields", "output:fields"]);
    expect(g.focus!["api"]).toEqual(expect.arrayContaining(["input:fields", "output:fields"]));
    expect(Object.values(g.focus!).flat()).not.toContain("api:endpoint");
  });

  it("lights a link's other end with the step or group it leaves", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "register" });
    expect(g.focus!["process:check-duplicate"]).toEqual(expect.arrayContaining(["process:reject-duplicate"]));
    expect(g.focus!["process:add-school-details"]).toEqual(expect.arrayContaining(["group:steps-get-additional-data"]));
    expect(g.focus!["group:steps-get-additional-data"]).toEqual(expect.arrayContaining(["process:add-school-details", "process:resolve-school"]));
    // In-order hand-ons are not links: Persistence doesn't light with Get Additional Data.
    expect(g.focus!["group:steps-get-additional-data"]).not.toContain("group:steps-persistence-and-response");
    const lit = highlightFor(g, "process:add-school-details", null).lit!;
    expect(g.edges.filter((e) => e.flow && lit.has(e.id)).map((e) => e.target)).toEqual(["group:steps-get-additional-data"]);
    // The lone reject step stands outside any box; the group that ends says so.
    const reject = g.nodes.find((n) => n.id === "process:reject-duplicate")!;
    expect(reject.parentId).toBeUndefined();
    expect(reject.data.ends).toBe(true);
    expect(g.nodes.find((n) => n.id === "group:steps-persistence-and-response")!.data).toMatchObject({ ends: true, emits: 4, flow: "StudentRecord → …" });
  });

  it("lights from Side effects only the steps that write or publish, not lookups", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "register" });
    expect(g.focus!["api:emits"]).toEqual(expect.arrayContaining(["process:check-duplicate", "process:save-student", "process:publish-event"]));
    expect(g.focus!["api:emits"]).not.toContain("process:resolve-school");
  });

  it("draws a dependency once, with one line per step that uses it and the verb on each line", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "register" });
    expect(g.nodes.filter((n) => n.id === "uses:student/res/student-db")).toHaveLength(1);
    const lines = g.edges.filter((e) => e.target === "uses:student/res/student-db");
    expect(lines.map((e) => [e.source, e.label, e.quiet])).toEqual([["process:check-duplicate", "read", true], ["process:save-student", "create", true]]);
    expect(g.nodes.filter((n) => n.id.startsWith("uses:")).every((n) => !n.data.io)).toBe(true);
    const db = g.nodes.find((n) => n.id === "uses:student/res/student-db")!;
    expect(db.data.sub).toContain("steps 2, 4");
    expect(db.data.info.table?.rows.map((r) => r[0])).toEqual(["SELECT WHERE idNumber = :idNumber", "INSERT Student"]);
    expect(g.focus!["uses:student/res/student-db"]).toEqual(expect.arrayContaining(["process:check-duplicate", "process:save-student"]));
    expect(g.aliases?.["call:save-student:student-db"]).toBe("uses:student/res/student-db");
  });

  it("puts calls in three columns: own code, data stores, everything beyond the service", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "register" });
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const x = (id: string) => {
      const n = byId.get(id)!;
      return n.parentId ? byId.get(n.parentId)!.position.x + n.position.x : n.position.x;
    };
    const xs = [...new Set(g.nodes.filter((n) => n.id.startsWith("uses:")).map((n) => Math.round(x(n.id))))].sort((a, b) => a - b);
    expect(xs).toHaveLength(3);
    const col = (id: string) => xs.indexOf(Math.round(x(id))) + 1;
    const calls = (pick: (id: string) => boolean) => g.nodes.filter((n) => n.id.startsWith("uses:") && pick(n.id)).map((n) => n.id);
    expect(calls((id) => /check-age|build-student-record/.test(id)).map(col)).toEqual([1, 1]);
    expect(calls((id) => /registration-locks|student-db|school-cache/.test(id)).map(col)).toEqual([2, 2, 2]);
    expect(calls((id) => /^uses:school$|school-day|student-events|notifications-topic|registration-notice/.test(id)).map(col)).toEqual([3, 3, 3, 3, 3]);
    // Nothing overlaps in a column, level boxes included.
    const tops = g.nodes.filter((n) => !n.parentId && (n.id.startsWith("uses:") || /^group:calls-/.test(n.id)));
    for (const c of xs) {
      const items = tops.filter((n) => Math.round(n.position.x + (n.id.startsWith("group:") ? 16 : 0)) === c).sort((a, b) => a.position.y - b.position.y);
      for (const [i, n] of items.slice(1).entries()) {
        const prev = items[i];
        expect(n.position.y, n.id).toBeGreaterThanOrEqual(prev.position.y + (prev.height ?? 86));
      }
    }
  });

  it("shows a group's description on its box", () => {
    const g = graphOf({ view: "feature", platform: "student", service: "student", feature: "filter" });
    const boxes = g.nodes.filter(isStepBox);
    expect(boxes.map((n) => n.data.label)).toEqual(["1. Input prep and validation", "2. Data persistence", "3. Return result"]);
    expect(boxes.map((n) => n.data.sub)).toEqual([
      "Checks the filters and turns them into a query.",
      "Reads the matching students from the database.",
      "Pages the rows and sends them back.",
    ]);
  });

  it("does not count or auto-increment a group called by a step", () => {
    const spec = pageView(m, { view: "feature", platform: "student", service: "student", feature: "filter" })!.tree!;
    const [first, middle, last] = spec.process.groups;
    const callerStep = spec.process.steps.find((st) => st.group === first.id)!;
    const g = layoutFeatureTree(
      {
        ...spec,
        process: {
          ...spec.process,
          links: [
            { from: callerStep.id, to: middle.boxId },
            { from: middle.boxId, to: last.boxId, implicit: true },
          ],
        },
      },
      new Set(),
    );
    const boxes = g.nodes.filter(isStepBox);
    expect(boxes.map((n) => n.data.label)).toEqual(["1. Input prep and validation", "Data persistence", "2. Return result"]);
    expect(boxes.map((n) => n.data.info.title)).toEqual(["1. Input prep and validation", "Data persistence", "2. Return result"]);
    // An implicit follow after a column-1 group stays in column 0 directly under the previous column-0 group, with a Process branch.
    expect(boxes[2].position.x).toBe(boxes[0].position.x);
    expect(boxes[2].position.y).toBe(boxes[0].position.y + boxes[0].height! + 24);
    expect(boxes[1].position.x).toBeGreaterThan(boxes[0].position.x);
    expect(g.edges.filter((e) => e.source === "group:process").map((e) => e.target)).toEqual([first.boxId, last.boxId]);
  });

  it("uses one box named Process when steps have no group, and none when folded", () => {
    const spec = pageView(m, { view: "feature", platform: "school", service: "roster", feature: "enroll" })!.tree!;
    const open = layoutFeatureTree(spec, new Set());
    expect(open.nodes.filter(isStepBox).map((n) => n.data.label)).toEqual(["Process"]);
    const folded = layoutFeatureTree(spec, new Set(["group:process"]));
    expect(folded.nodes.some((n) => isStepBox(n) || n.id.startsWith("process:"))).toBe(false);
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

  it("boxes data and messaging by kind, one column of titled top-level boxes with no outer lane", async () => {
    const g = await layoutGraph(graphOf({ view: "platform", platform: "notify" }));
    expect(g.nodes.some((n) => n.id === "group:data"), "no outer data lane").toBe(false);
    const sections = g.nodes.filter((n) => n.id.startsWith("group:data-")).sort((a, b) => a.position.y - b.position.y);
    expect(sections.every((n) => !n.parentId), "kind boxes are top level").toBe(true);
    expect(sections.map((n) => n.data.label).sort()).toEqual(["Databases", "Events", "External systems", "Queues", "Topics"]);
    expect(sections.every((n) => n.type === "lane")).toBe(true);
    expect(new Set(sections.map((n) => n.position.x)).size, "sections line up").toBe(1);
    for (const [i, s] of sections.slice(1).entries()) expect(s.position.y).toBeGreaterThan(sections[i].position.y + sections[i].height!);
    for (const s of sections) {
      const inside = g.nodes.filter((n) => n.parentId === s.id);
      expect(inside.length, s.id).toBeGreaterThan(0);
      expect(new Set(inside.map((n) => n.data.variant)).size, `${s.id} holds one kind`).toBe(1);
      expect(g.nodes.indexOf(s), "a box comes before what it holds").toBeLessThan(g.nodes.indexOf(inside[0]));
      for (const n of inside) {
        expect(n.position.x + BOX.w).toBeLessThanOrEqual(s.width!);
        expect(n.position.y + BOX.h).toBeLessThanOrEqual(s.height!);
      }
    }
  });

  it("lights a kind box with what it holds and whatever connects to that", async () => {
    const g = await layoutGraph(graphOf({ view: "platform", platform: "notify" }));
    const box = g.nodes.find((n) => n.id === "group:data-queue")!;
    expect(box.data.selectable).toBe(true);
    const queues = g.nodes.filter((n) => n.parentId === box.id).map((n) => n.id);
    const touching = g.edges.filter((e) => queues.includes(e.source) || queues.includes(e.target));
    const { sel, keep, lit } = highlightFor(g, box.id, null);
    expect(sel).toBe(box.id);
    expect([...keep!]).toEqual(expect.arrayContaining([box.id, ...queues, ...touching.map((e) => e.source)]));
    expect(keep!.has("group:data-database")).toBe(false);
    expect([...lit!].sort()).toEqual(touching.map((e) => e.id).sort());
  });

  it("lights a lane with everything in it", async () => {
    const g = await layoutGraph(graphOf({ view: "platform", platform: "notify" }));
    expect(g.nodes.filter((n) => n.type === "lane").every((n) => n.data.selectable)).toBe(true);
    const inside = g.nodes.filter((n) => n.parentId === "group:internal").map((n) => n.id);
    const { keep, lit } = highlightFor(g, "group:internal", null);
    expect([...keep!]).toEqual(expect.arrayContaining(inside));
    expect(lit!.size).toBe(g.edges.filter((e) => inside.includes(e.source) || inside.includes(e.target)).length);
  });

  it("keeps a kind box lit when something inside it is", async () => {
    const g = await layoutGraph(graphOf({ view: "platform", platform: "notify" }));
    const queue = g.nodes.find((n) => n.parentId === "group:data-queue")!;
    const { keep } = highlightFor(g, queue.id, null);
    expect([...keep!]).toEqual(expect.arrayContaining(["group:data-queue"]));
  });

  it("leaves the same room left and right of what every lane holds", async () => {
    const uneven: string[] = [];
    for (const r of routes(m).filter((r) => r.view === "platform")) {
      const { nodes } = await layoutGraph(graphOf(r));
      for (const lane of nodes.filter((n) => n.type === "lane")) {
        const inside = nodes.filter((n) => n.parentId === lane.id);
        const left = Math.min(...inside.map((n) => n.position.x));
        const right = lane.width! - Math.max(...inside.map((n) => n.position.x + (n.width ?? BOX.w)));
        if (Math.abs(left - right) > 1) uneven.push(`${JSON.stringify(r)} ${lane.id}: ${left} / ${right}`);
      }
    }
    expect(uneven).toEqual([]);
  });

  it("never overlaps lanes, or boxes that share a parent, on any server-laid-out page", async () => {
    for (const r of routes(m)) {
      const flat = pageView(m, r)!.graph;
      if (!flat) continue;
      const { nodes } = await layoutGraph(flat);
      const rect = (n: (typeof nodes)[number]) => ({ x: n.position.x, y: n.position.y, w: n.width ?? (n.data.big ? BOX.bigW : BOX.w), h: n.height ?? (n.data.big ? BOX.bigH : BOX.h) });
      for (const [i, a] of nodes.entries())
        for (const b of nodes.slice(i + 1)) {
          if (a.parentId !== b.parentId) continue;
          const p = rect(a);
          const q = rect(b);
          const hit = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
          expect(hit, `${JSON.stringify(r)}: ${a.id} overlaps ${b.id}`).toBe(false);
        }
    }
  });

  const hits = (a: Rect, b: Rect) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
  const segment = (a: Point, b: Point): Rect => ({ x: Math.min(a.x, b.x) - 1, y: Math.min(a.y, b.y) - 1, width: Math.abs(a.x - b.x) + 2, height: Math.abs(a.y - b.y) + 2 });

  /** Every line leaves the bottom of its box, enters the top of the other, turns only at right angles and crosses no box. */
  function expectCleanLines(g: Graph, rects: Map<string, Rect>) {
    for (const e of g.edges) {
      const { points } = e.route!;
      const s = rects.get(e.source)!;
      const t = rects.get(e.target)!;
      expect(points[0], e.id).toEqual({ x: s.x + s.width / 2, y: s.y + s.height });
      expect(points.at(-1), e.id).toEqual({ x: t.x + t.width / 2, y: t.y });
      expect(points[1].y, `${e.id} leaves downwards`).toBeGreaterThan(points[0].y);
      expect(points.at(-2)!.y, `${e.id} arrives downwards`).toBeLessThan(points.at(-1)!.y);
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        expect(a.x === b.x || a.y === b.y, `${e.id} has a slanted part`).toBe(true);
        for (const [id, r] of rects) expect(hits(segment(a, b), r), `${e.id} runs through ${id}`).toBe(false);
      }
    }
  }

  // AGENTS.md, "Landing page diagram": three equal-width architectural bands (Clients, Platforms, Shared libraries)
  // with animated bezier edges (bottom → top across rows, side → side on the same row).
  it("stacks the home page in equal-width architectural bands: clients, platforms, shared libraries", async () => {
    const g = await layoutGraph(graphOf({ view: "home" }));
    const lanes = g.nodes.filter((n) => n.type === "lane");
    expect(lanes.map((n) => n.id)).toEqual(["group:clients", "group:platforms", "group:libraries"]);
    expect(new Set(lanes.map((n) => n.width)).size).toBe(1);
    expect(lanes[0].position.y).toBeLessThan(lanes[1].position.y);
    expect(lanes[1].position.y).toBeLessThan(lanes[2].position.y);
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const abs = (id: string) => {
      const n = byId.get(id)!;
      const p = n.parentId ? byId.get(n.parentId)! : undefined;
      return { x: n.position.x + (p?.position.x ?? 0), y: n.position.y + (p?.position.y ?? 0) };
    };
    for (const e of g.edges) {
      const s = abs(e.source);
      const t = abs(e.target);
      expect(s.y < t.y || (s.y === t.y && s.x < t.x), e.id).toBe(true);
    }
  });

  it("draws the home page with animated bezier edges and directional handles", async () => {
    const g = await layoutGraph(graphOf({ view: "home" }));
    expect(g.direction).toBe("DOWN");
    expect(g.edges.length).toBeGreaterThan(0);
    for (const e of g.edges) {
      expect(e.route, e.id).toBeUndefined();
      expect(e.animated, e.id).toBe(true);
      expect(e.arrow, e.id).toBe(true);
      expect([
        ["sb", "tt"],
        ["sr", "tl"],
        ["sl", "tr"],
      ]).toContainEqual([e.sourceHandle, e.targetHandle]);
    }
  });

  it("keeps every home-page label clear of boxes and other labels, also after a box is dragged", async () => {
    const g = await layoutGraph(graphOf({ view: "home" }));
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const sides = { t: "top", r: "right", b: "bottom", l: "left" } as const;
    const side = (h?: string) => sides[h![1] as keyof typeof sides];
    for (const [dx, dy] of [[0, 0], [160, 40], [-60, 20], [250, 60], [0, 60]]) {
      const rects = new Map(g.nodes.filter((n) => n.type === "box").map((n) => {
        const p = byId.get(n.parentId!)!.position;
        const moved = n.id === "platform:school" ? { x: dx, y: dy } : { x: 0, y: 0 };
        return [n.id, rectOf({ x: p.x + n.position.x + moved.x, y: p.y + n.position.y + moved.y }, n.data.big)] as const;
      }));
      const lines = g.edges.map((e) => ({ id: e.id, label: e.label!, source: rects.get(e.source)!, target: rects.get(e.target)!, from: side(e.sourceHandle), to: side(e.targetHandle) }));
      const spots = placeLabels(lines, { boxes: [...rects.values()], within: { left: 0, right: byId.get("group:platforms")!.width! } });
      const labels = lines.map((l) => {
        const { width, height } = labelSize(l.label);
        const at = spots.get(l.id)!;
        return { id: l.id, x: at.x - width / 2, y: at.y - height / 2, width, height };
      });
      for (const [i, a] of labels.entries()) {
        expect(a.x >= 0 && a.x + a.width <= byId.get("group:platforms")!.width!, `${dx},${dy}: ${a.id} sticks out of the bands`).toBe(true);
        for (const [id, r] of rects) expect(hits(a, r), `${dx},${dy}: ${a.id} covers ${id}`).toBe(false);
        for (const b of labels.slice(i + 1)) expect(hits(a, b), `${dx},${dy}: ${a.id} covers ${b.id}`).toBe(false);
      }
    }
  });

  it("routeLines still routes cleanly around dragged boxes", async () => {
    const g = await layoutGraph(graphOf({ view: "home" }));
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const boxes = g.nodes.filter((n) => n.type === "box").map((n) => {
      const p = n.parentId ? byId.get(n.parentId)! : undefined;
      return { ...n, position: { x: n.position.x + (p?.position.x ?? 0), y: n.position.y + (p?.position.y ?? 0) } };
    });
    for (const [dx, dy] of [[0, 140], [-700, 40], [900, -500]]) {
      const moved = boxes.map((n) => (n.id === "platform:school" ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } } : n));
      const rects = new Map(moved.map((n) => [n.id, rectOf(n.position, n.data.big)]));
      const overlapped = [...rects].some(([a, r]) => [...rects].some(([b, q]) => a !== b && hits(r, q)));
      expect(overlapped, "test move must not stack boxes").toBe(false);
      const routes = routeLines(rects, g.edges);
      expectCleanLines({ ...g, edges: g.edges.map((e, i) => ({ ...e, route: routes[i] })) }, rects);
    }
  });
});

import { beforeAll, describe, expect, it } from "vitest";
import type { Graph } from "@/core/graph/types";
import { featureSpec } from "@/core/graph/views/feature";
import { layoutFeatureTree } from "@/core/layout/tree";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, Model } from "@/core/model/types";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const CREATE = "platforms/fees/services/payments/features/create-payment/v1/feature.yaml";
const CONFIRMED = "platforms/fees/services/payments/features/payment-confirmed/v1/feature.yaml";

let plain: Model;
/** Payments calls Find student from create-payment, and Filter students and School from payment-confirmed. */
let m: Model;
beforeAll(async () => {
  plain = (await new ArchitectureLoader(SAMPLE).load()).model;
  m = await loadVariant(async (d) => {
    await replaceIn(d, CREATE, "to: student/student\n", "to: student/student/find\n");
    await replaceIn(d, CONFIRMED, "      - to: fees/ledger/post-entry\n", "      - { id: filter, to: student/student/filter }\n      - { id: report, to: student/reporting/rollup }\n      - to: fees/ledger/post-entry\n");
  });
});
const spec = (x: Model, a: string) => featureSpec(x, x.entities[a] as Feature);
const draw = (x: Model, a: string, open: string[] | "all" = []): Graph => {
  const s = spec(x, a);
  return layoutFeatureTree(s, new Set(open === "all" ? [] : s.process.folded.filter((id) => !open.includes(id))));
};
const cards = (g: Graph) => g.nodes.filter((n) => n.id.startsWith("uses:")).map((n) => n.id);
const has = (g: Graph, from: string, to: string) => g.edges.some((e) => e.source === from && e.target === to);
const node = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)!;

describe("calls to other services, as platform → service → feature", () => {
  const A = "fees/payments/create-payment";

  it("starts at the platform when the call leaves this one, folded", () => {
    const g = draw(m, A);
    expect(cards(g)).toContain("uses:student");
    expect(cards(g).filter((id) => id.startsWith("uses:student/"))).toEqual([]);
    expect(has(g, "process:check-student", "uses:student")).toBe(true);
    expect(node(g, "uses:student").data).toMatchObject({ variant: "platform", open: false, sub: "Student Service · step 2" });
  });

  it("starts at the service when it is in this platform", () => {
    const a = "fees/payments/payment-confirmed";
    const g = draw(plain, a);
    expect(cards(g)).toContain("uses:fees/ledger");
    expect(cards(g)).not.toContain("uses:fees");
    expect(has(g, "process:post-ledger", "uses:fees/ledger")).toBe(true);
    const open = draw(plain, a, ["uses:fees/ledger"]);
    expect(has(open, "uses:fees/ledger", "uses:fees/ledger/post-entry")).toBe(true);
    expect(has(open, "process:post-ledger", "uses:fees/ledger/post-entry")).toBe(false);
  });

  it("opens to only what this page calls, not what the service's other features call", () => {
    const behind = (a: string) => cards(draw(m, a, "all")).filter((id) => /^uses:student(\/(student|reporting)(\/[a-z-]+)?)?$/.test(id)).sort();
    expect(behind(A)).toEqual(["uses:student", "uses:student/student", "uses:student/student/find"]);
    expect(behind("fees/payments/payment-confirmed")).toEqual(["uses:student", "uses:student/reporting", "uses:student/reporting/rollup", "uses:student/student", "uses:student/student/filter"]);
    expect(node(draw(m, "fees/payments/payment-confirmed", "all"), "uses:student").data).toMatchObject({ count: 2, open: true });
  });

  it("gives the Dependencies list the same chain, folded on its own", () => {
    const deps = (g: Graph) => g.nodes.filter((n) => /^dep:(student|fees\/ledger)(\/|$)/.test(n.id)).map((n) => n.id).sort();
    expect(deps(draw(m, A))).toEqual(["dep:student"]);
    expect(node(draw(m, A), "dep:student").data).toMatchObject({ variant: "platform", sub: "Student Service", count: 1, open: false, left: true });
    expect(deps(draw(m, A, ["uses:student"]))).toEqual(["dep:student"]);
    const g = draw(m, A, "all");
    expect(deps(g)).toEqual(["dep:student", "dep:student/student", "dep:student/student/find"]);
    expect(has(g, "group:deps", "dep:student") && has(g, "dep:student", "dep:student/student") && has(g, "dep:student/student", "dep:student/student/find")).toBe(true);
    expect(node(g, "dep:student/student/find").data.sub).toBe("GET /students/{id}");
    // Each column is further left, and no card covers another.
    const x = (id: string) => node(g, id).position.x;
    expect(x("dep:student/student/find")).toBeLessThan(x("dep:student/student"));
    expect(x("dep:student/student")).toBeLessThan(x("dep:student"));
    // Inside this platform it starts at the service.
    expect(deps(draw(plain, "fees/payments/payment-confirmed"))).toEqual(["dep:fees/ledger"]);
    expect(spec(m, A).focus["dep:student"]).toEqual(expect.arrayContaining(["uses:student", "process:check-student", "dep:student"]));
  });

  it("keeps chained cards apart, open or folded", () => {
    for (const f of Object.values(m.entities).filter((e): e is Feature => e.kind === "feature"))
      for (const open of [[], "all"] as const) {
        const g = draw(m, f.address, open === "all" ? "all" : []);
        const loose = g.nodes.filter((n) => /^(uses|dep):/.test(n.id) && !n.parentId);
        for (const [i, a] of loose.entries())
          for (const b of loose.slice(i + 1)) expect(Math.abs(a.position.x - b.position.x) >= (a.id.startsWith("dep:") || b.id.startsWith("dep:") ? 220 : 310) || Math.abs(a.position.y - b.position.y) >= 86, `${f.address}: ${a.id} and ${b.id}`).toBe(true);
        const ids = new Set(g.nodes.map((n) => n.id));
        for (const e of g.edges) expect(ids.has(e.source) && ids.has(e.target), e.id).toBe(true);
      }
  });

  it("lights the whole way from the step to the feature", () => {
    const { focus } = spec(m, A);
    const way = ["uses:student", "uses:student/student", "uses:student/student/find"];
    for (const id of ["process:check-student", "uses:student", "uses:student/student/find"]) expect(focus[id], id).toEqual(expect.arrayContaining([...way, "process:check-student"]));
  });
});

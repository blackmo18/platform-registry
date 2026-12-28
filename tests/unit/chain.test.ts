import { beforeAll, describe, expect, it } from "vitest";
import type { Graph } from "@/core/graph/types";
import { layoutGraph } from "@/core/layout";
import { openChain } from "@/core/layout/chain";
import { applyPins, type Pins } from "@/core/layout/pins";
import { rectOf } from "@/core/layout/sizes";
import { ArchitectureLoader } from "@/core/model/load";
import type { Model } from "@/core/model/types";
import { pageView } from "@/core/page";
import { highlightFor } from "@/ui/state/highlight";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const PAYMENTS = "platforms/fees/services/payments";
let plain: Model;
/** Payments calls Find student, and lists Filter students and the Reporting Service under uses. */
let m: Model;
beforeAll(async () => {
  plain = (await new ArchitectureLoader(SAMPLE).load()).model;
  m = await loadVariant(async (d) => {
    await replaceIn(d, `${PAYMENTS}/features/create-payment/v1/feature.yaml`, "to: student/student\n", "to: student/student/find\n");
    await replaceIn(d, `${PAYMENTS}/service.yaml`, "uses:\n", "uses:\n  - { to: student/student/filter, how: list }\n  - { to: student/reporting, how: later }\n");
  });
});
const page = (x: Model, p: string, s: string) => pageView(x, { view: "service", platform: p, service: s })!.graph!;
const platform = (x: Model, p: string) => pageView(x, { view: "platform", platform: p })!.graph!;
const folded = (g: Graph) => new Set(g.chain?.map((c) => c.parent));
const ids = (g: Graph) => g.nodes.map((n) => n.id);
const has = (g: Graph, from: string, to: string) => g.edges.some((e) => e.source === from && e.target === to);

describe("a service page's calls, as platform → service → feature", () => {
  it("shows only the platform, or the service inside this one, until opened", () => {
    const g = page(m, "fees", "payments");
    const shut = openChain(g, folded(g));
    expect(ids(shut)).toEqual(expect.arrayContaining(["platform:student", "dep:fees/ledger"]));
    expect(ids(shut).filter((id) => /^dep:(student\/|fees\/ledger\/)/.test(id))).toEqual([]);
    expect(shut.nodes.find((n) => n.id === "platform:student")!.data).toMatchObject({ variant: "platform", count: 2, open: false });
  });

  it("opens to each service and the features called or listed under uses", () => {
    const g = openChain(page(m, "fees", "payments"), new Set());
    expect(ids(g).filter((id) => id.startsWith("dep:student/"))).toEqual(["dep:student/student", "dep:student/student/find", "dep:student/student/filter", "dep:student/reporting"]);
    for (const [a, b] of [["service:fees/payments", "platform:student"], ["platform:student", "dep:student/student"], ["dep:student/student", "dep:student/student/filter"], ["service:fees/payments", "dep:fees/ledger"], ["dep:fees/ledger", "dep:fees/ledger/post-entry"]]) expect(has(g, a, b), `${a} → ${b}`).toBe(true);
    expect(ids(g)).not.toContain("dep:fees/ledger/list-balances");
    // Nothing behind it: no button.
    expect(g.nodes.find((n) => n.id === "dep:student/reporting")!.data.count).toBeUndefined();
  });

  it("keeps every card clear of the others, whatever is open", async () => {
    const pages = [m, plain].flatMap((x) => Object.values(x.entities).map((s) => ({ s, graph: s.kind === "service" ? page(x, s.platform, s.id) : s.kind === "platform" ? platform(x, s.id) : null })));
    for (const { s, graph } of pages) {
      if (!graph) continue;
      const g = await layoutGraph(graph);
      const all = [...folded(g)];
      for (const open of [[], all, ...all.map((id) => [id])]) {
        const o = openChain(g, new Set(all.filter((id) => !open.includes(id))));
        const top = o.nodes.filter((n) => !n.parentId).map((n) => ({ id: n.id, ...rectOf(n.position, n.data.big), ...(n.width ? { width: n.width, height: n.height! } : {}) }));
        for (const [i, a] of top.entries())
          for (const b of top.slice(i + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${s.address}, ${open.length} open: ${a.id} over ${b.id}`).toBe(true);
        // A lane still holds its boxes.
        for (const lane of o.nodes.filter((n) => n.type === "lane"))
          for (const n of o.nodes.filter((k) => k.parentId === lane.id)) expect(n.position.y + rectOf(n.position).height <= lane.height! && n.position.y >= 0, `${n.id} in ${lane.id}`).toBe(true);
        const known = new Set(ids(o));
        for (const e of o.edges) expect(known.has(e.source) && known.has(e.target), e.id).toBe(true);
      }
    }
  });

  it("lights the way to a card and what is behind it, not its neighbours", () => {
    const g = openChain(page(m, "fees", "payments"), new Set());
    const lit = highlightFor(g, "dep:student/student/find", null).keep!;
    expect([...lit].sort()).toEqual(["dep:student/student", "dep:student/student/find", "platform:student", "service:fees/payments"]);
    expect([...highlightFor(g, "platform:student", null).keep!]).toEqual(expect.arrayContaining(["service:fees/payments", "dep:student/reporting", "dep:student/student/filter"]));
    expect(highlightFor(g, "platform:student", null).keep!.has("dep:fees/ledger")).toBe(false);
  });

  it("lists who calls a feature on its card", () => {
    const find = page(m, "fees", "payments").chain!.find((c) => c.node.id === "dep:student/student/find")!.node.data.info;
    expect(find.table).toMatchObject({ head: ["Caller", "Endpoint"], rows: [[expect.any(String), "GET /students/{id}"]] });
  });
});

describe("a platform page's calls to other platforms", () => {
  it("has one card per platform in its lane, opening to services and features", () => {
    const g = platform(m, "fees");
    const others = g.groups!.find((l) => l.id === "group:others")!;
    expect(others.items).toEqual(["platform:student"]);
    expect(ids(openChain(g, folded(g))).filter((id) => id.startsWith("dep:student/"))).toEqual([]);
    const o = openChain(g, new Set());
    for (const [a, b] of [["service:fees/payments", "platform:student"], ["platform:student", "dep:student/student"], ["dep:student/student", "dep:student/student/find"]]) expect(has(o, a, b), `${a} → ${b}`).toBe(true);
  });

  it("puts that lane in the last column, so an opened card's line crosses no other lane", async () => {
    for (const p of ["fees", "student", "school"]) {
      const g = await layoutGraph(platform(plain, p));
      const lane = g.nodes.find((n) => n.id === "group:others")!;
      for (const o of g.nodes.filter((n) => n.type === "lane" && n.id !== lane.id)) expect(o.position.x, `${p}: ${o.id}`).toBeLessThan(lane.position.x + lane.width!);
    }
  });

  it("keeps a service that calls in apart from the same service being called", async () => {
    // Student Service calls Payments, which calls Student Service.
    const x = await loadVariant((d) => replaceIn(d, "platforms/student/services/student/service.yaml", "uses:\n", "uses:\n  - { to: fees/payments, how: ask }\n"));
    const o = openChain(platform(x, "fees"), new Set());
    expect(new Set(ids(o)).size).toBe(ids(o).length);
    expect(ids(o)).toEqual(expect.arrayContaining(["service:student/student", "dep:student/student"]));
    expect(has(o, "service:student/student", "service:fees/payments")).toBe(true);
  });

  it("lights only our services that use the card, and what a service of ours uses", () => {
    const g = openChain(platform(plain, "student"), new Set());
    const listed = g.nodes.filter((n) => /^dep:school\//.test(n.id)).map((n) => n.id);
    expect(listed).toContain("dep:school/schools");
    expect([...highlightFor(g, "service:student/student", null).keep!]).toEqual(expect.arrayContaining(["platform:school", ...listed]));
    const keep = highlightFor(g, "dep:school/schools", null).keep!;
    expect(keep.has("service:student/student") && keep.has("platform:school")).toBe(true);
    expect(keep.has("service:student/reporting") || keep.has("dep:identity/auth")).toBe(false);
  });
});

describe("opening a card that was moved by hand", () => {
  it("draws what is behind it beside where it is now", async () => {
    const onPage = (g: Graph, id: string) => {
      const n = g.nodes.find((x) => x.id === id)!;
      const lane = g.nodes.find((x) => x.id === n.parentId);
      return { x: n.position.x + (lane?.position.x ?? 0), y: n.position.y + (lane?.position.y ?? 0) };
    };
    for (const graph of [platform(plain, "student"), page(plain, "student", "student")]) {
      const g = await layoutGraph(graph);
      const moved = "platform:school";
      const box = g.nodes.find((n) => n.id === moved)!.parentId ?? moved;
      // As a drop saves it: every box pinned with the card still folded.
      const pins: Pins = Object.fromEntries(openChain(g, folded(g)).nodes.map((n) => [n.id, { ...n.position, ...(n.parentId ? { parent: n.parentId } : {}), ...(n.type === "lane" ? { w: n.width!, h: n.height! } : {}) }]));
      pins[box] = { ...pins[box], y: pins[box].y + 3000 };
      const o = applyPins(openChain(g, new Set()), pins, undefined, new Map(g.chain!.map((c) => [c.node.id, c.parent]))).graph;
      const [a, b] = [onPage(o, moved), onPage(o, "dep:school/schools")];
      expect(b.x).toBeGreaterThan(a.x);
      expect(Math.abs(b.y - a.y)).toBeLessThan(200);
    }
  });
});

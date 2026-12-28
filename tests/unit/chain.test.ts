import { beforeAll, describe, expect, it } from "vitest";
import type { Graph } from "@/core/graph/types";
import { layoutGraph } from "@/core/layout";
import { openChain } from "@/core/layout/chain";
import { rectOf } from "@/core/layout/sizes";
import { ArchitectureLoader } from "@/core/model/load";
import type { Model, Service } from "@/core/model/types";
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
    for (const s of [...Object.values(m.entities), ...Object.values(plain.entities)].filter((e): e is Service => e.kind === "service")) {
      const x = m.entities[s.address] === s ? m : plain;
      const g = await layoutGraph(page(x, s.platform, s.id));
      const all = [...folded(g)];
      for (const open of [[], all, ...all.map((id) => [id])]) {
        const o = openChain(g, new Set(all.filter((id) => !open.includes(id))));
        const top = o.nodes.filter((n) => !n.parentId).map((n) => ({ id: n.id, ...rectOf(n.position, n.data.big), ...(n.width ? { width: n.width, height: n.height! } : {}) }));
        for (const [i, a] of top.entries())
          for (const b of top.slice(i + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${s.address}, ${open.length} open: ${a.id} over ${b.id}`).toBe(true);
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

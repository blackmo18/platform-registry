import { beforeAll, describe, expect, it } from "vitest";
import type { Graph } from "@/core/graph/types";
import { homeKey, homeUrl, isHomeKey, parseHomeFilter } from "@/core/home-filter";
import { layoutGraph } from "@/core/layout";
import { ArchitectureLoader } from "@/core/model/load";
import type { Model } from "@/core/model/types";
import { pageView } from "@/core/page";
import { layoutKeyOk } from "@/server/layout-files";
import { SAMPLE } from "./helpers";

let m: Model;
beforeAll(async () => {
  m = (await new ArchitectureLoader(SAMPLE).load()).model;
});
const page = (platforms: string[], only = false) => pageView(m, { view: "home", filter: { platforms, only } })!;
const inside = (g: Graph, p: string) => g.nodes.filter((n) => n.parentId === `platform:${p}`).map((n) => n.id).sort();
const lines = (g: Graph) => g.edges.map((e) => `${e.id} ${e.label}`);

describe("the landing page filter", () => {
  const known = ["fees", "notify", "student"];

  it("reads the URL, leaving out unknown platforms, and writes one URL and key per view", () => {
    expect(parseHomeFilter({}, known)).toBeNull();
    expect(parseHomeFilter({ platforms: "nope" }, known)).toBeNull();
    const f = parseHomeFilter({ platforms: ["student,nope", "fees,fees"], only: "1" }, known)!;
    expect(f).toEqual({ platforms: ["fees", "student"], only: true });
    expect(homeUrl(f)).toBe("/?platforms=fees,student&only=1");
    expect(homeUrl({ platforms: [], only: true })).toBe("/");
    expect(homeKey(f)).toBe("home/only/fees/student");
    expect(layoutKeyOk(homeKey(f))).toBe(true);
    for (const k of ["home", "home/with/fees", "home/only/fees/student"]) expect(isHomeKey(k, known), k).toBe(true);
    for (const k of ["home/with", "home/with/student/fees", "home/with/nope", "home/x/fees", "fees"]) expect(isHomeKey(k, known), k).toBe(false);
  });

  it("opens a picked platform up to all its services, with lines from service to service", () => {
    const g = page(["fees"]).graph!;
    expect(inside(g, "fees")).toEqual(["dep:fees/res/finance-alerts", "dep:fees/res/payment-events", "service:fees/ledger", "service:fees/payments", "service:fees/reconciliation"]);
    expect(lines(g)).toEqual(expect.arrayContaining(["service:fees/payments->service:student/student calls", "service:fees/payments->service:fees/ledger calls", "client:parent-portal->service:fees/payments calls"]));
    expect(g.nodes.filter((n) => n.data.variant === "client").map((n) => n.id)).toEqual(["client:parent-portal"]);
  });

  it("fades a connected platform and shows only its services involved, joined through the topic they share", () => {
    const g = page(["fees"]).graph!;
    expect(inside(g, "student")).toEqual(["service:student/student"]);
    expect(inside(g, "notify")).toEqual(["service:notify/dispatcher"]);
    expect(g.nodes.filter((n) => n.data.faint && n.type === "lane").map((n) => n.id).sort()).toEqual(["platform:notify", "platform:student"]);
    expect(lines(g)).toEqual(expect.arrayContaining(["service:fees/payments->dep:fees/res/payment-events uses", "service:notify/dispatcher->dep:fees/res/payment-events consumes"]));
    // Student also calls School and Identity, but neither end is picked.
    expect(g.nodes.some((n) => /school|identity/.test(n.id))).toBe(false);
  });

  it("hides connected platforms with only", () => {
    const g = page(["fees"], true).graph!;
    expect(g.nodes.filter((n) => n.data.variant === "platform").map((n) => n.id)).toEqual(["platform:fees"]);
    expect(g.edges.some((e) => /student|notify/.test(e.id))).toBe(false);
  });

  it("lays every filtered page out in the same bands, each platform holding its boxes, on curves", async () => {
    for (const picked of [["fees"], ["student", "fees"], [...m.platforms]]) {
      const g = await layoutGraph(page(picked).graph!);
      expect(g.nodes.filter((n) => n.type === "lane" && !n.parentId).map((n) => n.id)).toEqual(["group:clients", "group:platforms", ...(g.nodes.some((n) => n.data.variant === "library") ? ["group:libraries"] : [])]);
      const byId = new Map(g.nodes.map((n) => [n.id, n]));
      for (const n of g.nodes) {
        if (n.type === "lane") expect(n.width! > 0 && n.height! > 0, n.id).toBe(true);
        const p = n.parentId ? byId.get(n.parentId)! : null;
        if (!p) continue;
        expect(g.nodes.indexOf(p), `${n.id} comes after its box`).toBeLessThan(g.nodes.indexOf(n));
        expect(n.position.x >= 0 && n.position.x + (n.width ?? 220) <= p.width! && n.position.y >= 0 && n.position.y + (n.height ?? 88) <= p.height!, `${n.id} fits ${p.id}`).toBe(true);
      }
      for (const e of g.edges) expect([!!e.sourceHandle, e.route, e.animated], e.id).toEqual([true, undefined, true]);
    }
  });

  it("puts a box that links sideways at that side of its platform, so its line passes no neighbour", async () => {
    const g = await layoutGraph(page(["fees", "student"], true).graph!);
    const x = (id: string) => g.nodes.find((n) => n.id === `service:${id}`)!.position.x;
    expect(x("fees/payments")).toBeGreaterThan(x("fees/reconciliation"));
    expect(x("student/student")).toBeLessThan(x("student/reporting"));
    const e = g.edges.find((l) => l.id === "service:fees/payments->service:student/student")!;
    expect([e.sourceHandle, e.targetHandle]).toEqual(["sr", "tl"]);
  });

  it("lists the picked platforms' services in the side panel", () => {
    expect(page(["fees"]).lists.map((l) => l.title)).toEqual(["Fees Platform", "Connected platforms"]);
    expect(page(["fees"], true).lists).toHaveLength(1);
  });
});

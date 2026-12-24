import { beforeAll, describe, expect, it } from "vitest";
import type { Graph, Info } from "@/core/graph/types";
import { nodeId } from "@/core/graph/ids";
import { featureSpec } from "@/core/graph/views/feature";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, Model } from "@/core/model/types";
import { pageView } from "@/core/page";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

let m: Model;
beforeAll(async () => {
  m = (await new ArchitectureLoader(SAMPLE).load()).model;
});
const rows = (i?: Info) => Object.fromEntries(i?.rows ?? []);
const spec = (x: Model, a: string) => featureSpec(x, x.entities[a] as Feature);
const target = (x: Model, a: string, to: string) => spec(x, a).process.targets.find((t) => t.id === nodeId.uses(to))!.data;
const node = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)!.data;
const service = (x: Model, p: string, s: string) => pageView(x, { view: "service", platform: p, service: s })!.graph!;
const CREATE = "platforms/fees/services/payments/features/create-payment/v1/feature.yaml";
const nameEndpoint = (d: string) => replaceIn(d, CREATE, "to: student/student\n", "to: student/student/find\n");

describe("a called endpoint, on a feature page", () => {
  it("names the platform, the service and the endpoint", () => {
    const d = target(m, "fees/payments/payment-confirmed", "fees/ledger/post-entry");
    expect(rows(d.info)).toMatchObject({ Platform: "Fees Platform", Service: "Ledger Service", Endpoint: "gRPC · rpc Ledger.PostEntry" });
    expect(d.sub).toBe("Ledger Service · step 3");
  });

  it("says the endpoint is not named when the step names only the service", () => {
    const d = target(m, "fees/payments/create-payment", "student/student");
    expect(rows(d.info)).toMatchObject({ Platform: "Student Platform", Service: "Student Service", Endpoint: expect.stringMatching(/^Not named: step 2 calls the service/) });
    expect(d).toMatchObject({ variant: "neighbour", sub: "Student Platform · step 2" });
  });

  it("names it, with the other platform, once the step points at the feature", async () => {
    const x = await loadVariant(nameEndpoint);
    const d = target(x, "fees/payments/create-payment", "student/student/find");
    expect(rows(d.info).Endpoint).toBe("HTTP · GET /students/{id}");
    expect(d.sub).toBe("Student Service · Student Platform · step 2");
  });

  it("names both in the step's own Calls table, and leaves what is not a service alone", () => {
    const calls = (a: string) => spec(m, a).process.steps.flatMap((s) => s.data.info!.table?.rows.map((r) => r[0]) ?? []);
    expect(calls("fees/payments/payment-confirmed")).toContain("Post ledger entry · Ledger Service · Fees Platform");
    expect(calls("fees/payments/create-payment")).toEqual(expect.arrayContaining(["Student Service · Student Platform", "Payment provider"]));
  });

  it("tells another platform's service from a system outside every platform", () => {
    expect(target(m, "fees/payments/create-payment", "fees/res/payment-provider").variant).toBe("external");
  });
});

describe("a service it depends on, or that calls in", () => {
  it("lists the endpoints called and the features calling them, on the service page", () => {
    const i = node(service(m, "fees", "payments"), nodeId.dep("fees/ledger")).info!;
    expect(rows(i)["Endpoints called"]).toBe("gRPC · rpc Ledger.PostEntry");
    expect(i.table!.rows).toEqual([["Record confirmed payment, step 3", "gRPC · rpc Ledger.PostEntry", expect.stringContaining("Ledger.PostEntry")]]);
  });

  it("counts the calls that name no endpoint, and shows the platform on the box", () => {
    const d = node(service(m, "fees", "payments"), nodeId.dep("student/student"));
    expect(d.sub).toBe("Student Platform");
    expect(rows(d.info)["Endpoints called"]).toBe("1 call to the service, endpoint not named");
  });

  it("says so when no step calls what uses declares", async () => {
    const x = await loadVariant((d) => replaceIn(d, "platforms/fees/services/ledger/service.yaml", "uses:\n", "uses:\n  - { to: student/student, how: later }\n"));
    expect(rows(node(service(x, "fees", "ledger"), nodeId.dep("student/student")).info)["Endpoints called"]).toMatch(/^None/);
  });

  it("does the same on platform pages, in both directions", async () => {
    const x = await loadVariant(nameEndpoint);
    const page = (p: string) => pageView(x, { view: "platform", platform: p })!.graph!;
    for (const i of [node(page("fees"), nodeId.dep("student/student")).info, node(page("student"), nodeId.dep("fees/payments")).info, node(service(x, "student", "student"), nodeId.service("fees/payments")).info]) {
      expect(rows(i)["Endpoints called"]).toBe("HTTP · GET /students/{id}");
      expect(i!.table!.rows).toHaveLength(1);
    }
  });
});

describe("lines say one word; the details box has the rest", () => {
  const line = (g: Graph, from: string, to: string) => g.edges.find((e) => e.source === from && e.target === to)!;

  it("names what the service does there, with how: as the detail", () => {
    const g = service(m, "student", "student");
    const me = nodeId.service("student/student");
    expect(line(g, me, nodeId.dep("school/schools"))).toMatchObject({ label: "calls", detail: "GET /schools" });
    expect(line(g, me, nodeId.dep("student/res/student-events"))).toMatchObject({ label: "publishes", detail: "publish" });
    expect(line(g, me, nodeId.dep("student/res/student-db"))).toMatchObject({ label: "reads · writes", detail: "read / write" });
    expect(line(g, me, nodeId.dep("student/student/res/registration-locks")).label).not.toContain("owns");
  });

  it("never draws a sentence, on any platform or service page", () => {
    const words = new Set(["calls", "uses", "owns", "has", "reads", "writes", "publishes", "consumes"]);
    for (const e of Object.values(m.entities)) {
      const g = e.kind === "platform" ? pageView(m, { view: "platform", platform: e.id })!.graph! : e.kind === "service" ? service(m, e.platform, e.id) : null;
      for (const l of g?.edges ?? []) for (const w of l.label!.split(" · ")) expect(words, `${l.id}: ${l.label}`).toContain(w);
    }
  });

  it("names the service on the home page", () => {
    const g = pageView(m, { view: "home" })!.graph!;
    expect(line(g, nodeId.platform("student"), nodeId.platform("school"))).toMatchObject({ label: "Schools Service", detail: "Schools Service: school search" });
  });
});

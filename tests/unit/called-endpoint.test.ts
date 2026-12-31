import { beforeAll, describe, expect, it } from "vitest";
import type { Graph, Info } from "@/core/graph/types";
import { nodeId } from "@/core/graph/ids";
import { callParts } from "@/core/graph/views/calls";
import { featureSpec } from "@/core/graph/views/feature";
import { openChain } from "@/core/layout/chain";
import { ArchitectureLoader } from "@/core/model/load";
import type { Call, Feature, Model } from "@/core/model/types";
import { lineKey } from "@/core/versions";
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
/** A service page with every platform and service card opened. */
const service = (x: Model, p: string, s: string) => openChain(pageView(x, { view: "service", platform: p, service: s })!.graph!, new Set());
const CREATE = "platforms/fees/services/payments/features/create-payment/v1/feature.yaml";
const nameEndpoint = (d: string) => replaceIn(d, CREATE, "to: student/student\n", "to: student/student/find\n");

describe("a called endpoint, on a feature page", () => {
  it("names the platform, the service and the endpoint", () => {
    const d = target(m, "fees/payments/payment-confirmed", "fees/ledger/post-entry");
    expect(rows(d.info)).toMatchObject({ Platform: "Fees Platform", Service: "Ledger Service", Endpoint: "gRPC · rpc Ledger.PostEntry" });
    expect(d.sub).toBe("rpc Ledger.PostEntry · step 3");
  });

  it("says the endpoint is the step's own words when the step names only the service", () => {
    const d = target(m, "fees/payments/create-payment", "student/student");
    expect(rows(d.info)).toMatchObject({ Platform: "Student Platform", Service: "Student Service", Endpoint: "GET /students/{studentId} (as written in the step, not checked)" });
    expect(d).toMatchObject({ variant: "service", sub: "step 2" });
  });

  it("names it, with the other platform, once the step points at the feature", async () => {
    const x = await loadVariant(nameEndpoint);
    const d = target(x, "fees/payments/create-payment", "student/student/find");
    expect(rows(d.info).Endpoint).toBe("HTTP · GET /students/{id}");
    expect(d.sub).toBe("GET /students/{id} · step 2");
  });

  it("heads each call of a step with its URL, method or name(), with no Call column", () => {
    const table = (a: string, id: string) => spec(m, a).process.steps.find((s) => s.id === nodeId.process(id))!.data.info!.table!;
    expect(table("fees/payments/payment-confirmed", "post-ledger")).toMatchObject({ lead: true, rows: [["rpc Ledger.PostEntry", "{ paymentId, studentId, amount }", "PostEntryResponse { entryId }"]] });
    const heads = spec(m, "fees/payments/create-payment").process.steps.flatMap((s) => s.data.info!.table?.rows.map((r) => r[0]) ?? []);
    expect(heads).toEqual(expect.arrayContaining(["validateUuid()", "GET /students/{studentId}", "POST /v1/intents"]));
  });

  it("tells another platform's service from a system outside every platform", () => {
    expect(target(m, "fees/payments/create-payment", "fees/res/payment-provider").variant).toBe("external");
  });
});

describe("a service it depends on, or that calls in", () => {
  it("lists the endpoints called and the features calling them, on the service page", () => {
    const i = node(service(m, "fees", "payments"), nodeId.dep("fees/ledger")).info!;
    expect(rows(i)["Endpoints called"]).toBe("gRPC · rpc Ledger.PostEntry");
    expect(i.table!.head).toEqual(["Caller", "Endpoint"]);
    expect(i.table!.rows).toEqual([["Record confirmed payment", "rpc Ledger.PostEntry"]]);
  });

  it("lights the service when a feature that calls one of its endpoints is hovered", () => {
    expect(service(m, "fees", "payments").focus![nodeId.feature(lineKey(m.entities["fees/payments/payment-confirmed"] as Feature))]).toContain(nodeId.dep("fees/ledger"));
  });

  it("marks an endpoint only the step names, behind its platform on the page", () => {
    const d = node(service(m, "fees", "payments"), nodeId.dep("student/student"));
    expect(d.variant).toBe("service");
    expect(node(service(m, "fees", "payments"), nodeId.platform("student")).sub).toBe("Student Service");
    expect(rows(d.info)["Endpoints called"]).toBe("GET /students/{studentId} (as written in the step, not checked)");
  });

  it("says so when no step calls what uses declares", async () => {
    const x = await loadVariant((d) => replaceIn(d, "platforms/fees/services/ledger/service.yaml", "uses:\n", "uses:\n  - { to: student/student, how: later }\n"));
    expect(rows(node(service(x, "fees", "ledger"), nodeId.dep("student/student")).info)["Endpoints called"]).toMatch(/^None/);
  });

  it("does the same on platform pages, in both directions", async () => {
    const x = await loadVariant(nameEndpoint);
    const page = (p: string) => openChain(pageView(x, { view: "platform", platform: p })!.graph!, new Set());
    for (const i of [node(page("fees"), nodeId.dep("student/student")).info, node(page("student"), nodeId.service("fees/payments")).info, node(service(x, "student", "student"), nodeId.service("fees/payments")).info]) {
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
    expect(line(g, me, nodeId.platform("school"))).toMatchObject({ label: "calls", detail: "GET /schools" });
    expect(line(g, me, nodeId.dep("student/res/student-events"))).toMatchObject({ label: "publishes", detail: "publish" });
    expect(line(g, me, nodeId.dep("student/res/student-db"))).toMatchObject({ label: "reads · writes", detail: "read / write" });
    expect(line(g, me, nodeId.dep("student/student/res/registration-locks")).label).not.toContain("owns");
  });

  it("never draws a sentence, on any platform or service page", () => {
    const words = new Set(["calls", "uses", "owns", "has", "reads", "writes", "publishes", "consumes"]);
    for (const e of Object.values(m.entities)) {
      const g = e.kind === "platform" ? pageView(m, { view: "platform", platform: e.id })!.graph! : e.kind === "service" ? service(m, e.platform, e.id) : null;
      for (const l of g?.edges ?? []) for (const w of l.label?.split(" · ") ?? []) expect(words, `${l.id}: ${l.label}`).toContain(w);
    }
  });

  it("names the service on the home page", () => {
    const g = pageView(m, { view: "home" })!.graph!;
    expect(line(g, nodeId.platform("student"), nodeId.platform("school"))).toMatchObject({ label: "Schools Service", detail: "Schools Service: school search" });
  });
});

describe("a call, split into what is called and its payload", () => {
  const split = (to: string | null, sends: string, more: Partial<Call> = {}) => Object.values(callParts(m, { to, sends, ...more } as Call));

  it.each([
    ["school/schools", "GET /schools/{id} · { id: schoolId }", "GET /schools/{id}", "{ id: schoolId }"],
    ["school/schools", "GET /schools?name= · { name }", "GET /schools?name=", "{ name }"],
    ["fees/res/payment-provider", "POST /v1/intents { amount, currency }", "POST /v1/intents", "{ amount, currency }"],
    ["student/student", "GET /students/{studentId}", "GET /students/{studentId}", ""],
    ["student/student", "Query", "", "Query"],
    ["fees/ledger/post-entry", "Ledger.PostEntry { paymentId }", "rpc Ledger.PostEntry", "{ paymentId }"],
    ["school/schools/by-id", "{ id }", "GET /schools/{id}", "{ id }"],
    ["student/res/student-events", "student.registered { studentId }", "student.registered", "{ studentId }"],
    ["student/res/student-events", "SavedStudent", "", "SavedStudent"],
    ["student/res/student-events", "commit offset", "commit offset", ""],
    ["student/res/student-db", "INSERT Student { studentId }", "INSERT Student", "{ studentId }"],
    ["student/student/res/registration-locks", "SET NX lock:{idNumber} EX 30", "SET NX lock:{idNumber} EX 30", ""],
    ["student/res/school-cache", "GET school:{schoolId}", "GET school:{schoolId}", ""],
  ])("%s: %s", (to, sends, call, payload) => {
    expect(m.entities[to], to).toBeDefined();
    expect(split(to, sends)).toEqual([call, payload]);
  });

  it("names a function, and a feature called directly, as name()", async () => {
    expect(split("student/student/fn/build-student-record", "{ request, school }")).toEqual(["buildStudentRecord()", "{ request, school }"]);
    const x = await loadVariant((d) => replaceIn(d, "platforms/student/services/student/features/find/v1/feature.yaml", /^entry:\n/m, "entry:\n  fn: { name: findStudent }\n"));
    expect(callParts(x, { to: "student/student/find", sends: "id, lastName", inProcess: true } as Call)).toEqual({ call: "findStudent()", sends: "id, lastName" });
  });

  it("heads a called service's calls the same way", () => {
    expect(target(m, "fees/payments/create-payment", "student/student").info!.table).toEqual({
      title: "Calls", lead: true, head: ["Call", "Sends", "Receives"], rows: [["GET /students/{studentId}", "—", "Student | 404"]],
    });
  });
});

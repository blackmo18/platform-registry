import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { nodeId } from "@/core/graph/ids";
import { reachOf } from "@/core/graph/info";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, Library, Model, Platform, Service } from "@/core/model/types";
import { functionCatalogue, pageView } from "@/core/page";
import { urlOf } from "@/core/urls";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const ROLLUP = "platforms/student/services/reporting/features/rollup/v1/feature.yaml";
const ENROLL = "platforms/school/services/roster/features/enroll/v1/feature.yaml";
const SVC_LIB_FN = "student/student/lib/student-rules/check-age";
const PLT_LIB_FN = "student/lib/student-shared/school-day";
const SVC_RES = "student/student/res/registration-locks";
const find = (m: Model, text: string) => m.diagnostics.find((d) => `${d.message} ${d.hint ?? ""}`.includes(text));
/** Points the rollup's derive-day call somewhere else. */
const rollupCalls = (to: string) => (d: string) => replaceIn(d, ROLLUP, "to: lib/student-shared/school-day", `to: ${to}`);

let m: Model;
beforeAll(async () => {
  m = (await new ArchitectureLoader(SAMPLE).load()).model;
});

describe("libraries and resources at each level", () => {
  it("puts each library and resource with the platform or service whose folder holds it", () => {
    expect((m.entities.student as Platform).libraries).toEqual(["student/lib/student-shared"]);
    expect((m.entities.student as Platform).resources).not.toContain(SVC_RES);
    const svc = m.entities["student/student"] as Service;
    expect(svc.libraries).toEqual(["student/student/lib/student-rules"]);
    expect(svc.resources).toEqual([SVC_RES]);
    expect(m.entities["student/student/lib/student-rules"]).toMatchObject({ level: "service", scope: "student/student" });
    expect(m.entities["student/lib/student-shared"]).toMatchObject({ level: "platform", scope: "student" });
    expect(m.entities["lib/shared"]).toMatchObject({ level: "global", scope: null });
    expect((m.entities["student/student/lib/student-rules"] as Library).functions).toEqual([SVC_LIB_FN]);
  });

  it("resolves short references to the nearest level", () => {
    const calls = (f: string) => (m.entities[f] as Feature).steps.flatMap((s) => s.calls.map((c) => c.to));
    expect(calls("student/student/register")).toEqual(expect.arrayContaining([SVC_LIB_FN, PLT_LIB_FN, SVC_RES]));
    expect(calls("student/reporting/rollup")).toContain(PLT_LIB_FN);
  });

  it.each([
    ["a sibling service uses a service library", SVC_LIB_FN, "belongs to service student/student and can't be used from student/reporting"],
    ["a sibling service uses a service resource", SVC_RES, "belongs to service student/student and can't be used from student/reporting"],
  ])("rejects it when %s", async (_name, to, text) => {
    const x = await loadVariant(rollupCalls(to));
    expect(find(x, text)).toMatchObject({ severity: "error", file: ROLLUP });
  });

  it("rejects a platform library used from another platform", async () => {
    const x = await loadVariant((d) => replaceIn(d, ENROLL, "to: lib/shared/validate-uuid", `to: ${PLT_LIB_FN}`));
    expect(find(x, "belongs to platform student and can't be used from school/roster")).toMatchObject({ severity: "error", file: ENROLL });
  });

  it("rejects a step calling a library function marked private", async () => {
    const x = await loadVariant((d) => replaceIn(d, "platforms/student/libraries/student-shared/v1/functions/school-day.yaml", "visibility: public", "visibility: private"));
    expect(find(x, "is private to its library")).toMatchObject({ severity: "error", file: ROLLUP });
  });

  it("warns when a library shadows one a level up", async () => {
    const x = await loadVariant(async (d) => {
      await mkdir(path.join(d, "libraries/student-rules/v1/functions"), { recursive: true });
      await writeFile(path.join(d, "libraries/student-rules/v1/library.yaml"), "apiVersion: registry/v1\nkind: library\nid: student-rules\nversion: 1.0.0\nstatus: live\nname: Rules\nmodule: rules\nowner: Team\ndescription: Global rules.\n");
      await replaceIn(d, "registry.yaml", "libraries:\n", "libraries:\n  student-rules: v1\n");
    });
    expect(find(x, `Library "student-rules" shadows lib/student-rules`)).toMatchObject({ severity: "warning", file: "platforms/student/services/student/libraries/student-rules/v1/library.yaml" });
  });

  it("warns when a service function is essential", async () => {
    const x = await loadVariant((d) => replaceIn(d, "platforms/student/services/student/functions/build-student-record.yaml", "type: function\n", "type: function\nessential: true\n"));
    expect(find(x, "can't be essential: nobody outside Student Service")).toMatchObject({ severity: "warning" });
  });

  it("links each level to the page that shows it", () => {
    expect(urlOf(PLT_LIB_FN)).toBe("/platform/student/library/student-shared/function/school-day");
    expect(urlOf(SVC_LIB_FN)).toBe("/platform/student/service/student/library/student-rules/function/check-age");
    expect(urlOf(SVC_RES)).toBe(`/platform/student/service/student#${nodeId.dep(SVC_RES)}`);
    expect(urlOf("student/lib/student-shared")).toBe(`/platform/student#${nodeId.library("student/lib/student-shared")}`);
  });
});

describe("facing: who may call a service", () => {
  const LEDGER_YAML = "platforms/fees/services/ledger/service.yaml";
  const FILTER = "platforms/student/services/student/features/filter/v1/feature.yaml";
  const STUDENT_YAML = "platforms/student/services/student/service.yaml";
  /** Student, on another platform, calls the ledger, which faces `facing`. */
  const calling = (facing: string, to = "fees/ledger/list-balances") => loadVariant(async (d) => {
    await replaceIn(d, LEDGER_YAML, "facing: internal", `facing: ${facing}`);
    await replaceIn(d, STUDENT_YAML, "uses:\n", "uses:\n  - { to: fees/ledger, how: balances }\n");
    await replaceIn(d, FILTER, /^( *)- id: (.*)$/m, `$1- id: $2\n$1  calls: [{ to: ${to}, effect: read }]`);
  });
  const errors = (x: Model) => x.diagnostics.filter((d) => d.severity === "error");

  it.each(["fees/ledger/list-balances", "fees/ledger"])("internal: another platform may not call %s, in a step or under uses", async (to) => {
    const said = errors(await calling("internal", to));
    expect(said.map((e) => e.file).sort()).toEqual([FILTER, STUDENT_YAML].sort());
    for (const e of said) expect(e).toMatchObject({ message: "fees/ledger is internal to platform fees, so student/student can't call it.", hint: expect.stringContaining("facing: platforms") });
  });

  it.each(["platforms", "client"])("%s: another platform may", async (facing) => {
    expect(errors(await calling(facing))).toEqual([]);
  });

  it("platforms: a client app may not", async () => {
    const x = await loadVariant((d) => replaceIn(d, "platforms/fees/services/payments/service.yaml", "facing: client", "facing: platforms"));
    expect(errors(x)).toEqual([expect.objectContaining({ message: expect.stringContaining("open to other platforms, not to client apps") })]);
  });

  it("puts each kind in its own lane on the platform page", async () => {
    const x = await loadVariant((d) => replaceIn(d, "platforms/identity/services/auth/service.yaml", "facing: client", "facing: platforms"));
    expect(errors(x)).toEqual([]);
    const groups = pageView(x, { view: "platform", platform: "identity" })!.graph!.groups!;
    expect(groups.find((g) => g.title === "Platform-facing services")!.items).toEqual([nodeId.service("identity/auth")]);
    expect(groups.map((g) => g.title)).not.toContain("Client-facing services");
  });
});

describe("visibility", () => {
  it("is required in a library, and refused on a service's function", async () => {
    const lib = await loadVariant((d) => replaceIn(d, "platforms/student/libraries/student-shared/v1/functions/school-day.yaml", "visibility: public\n", ""));
    expect(find(lib, "is in a library, so it must say who may call it")).toMatchObject({ severity: "error" });
    const svc = await loadVariant((d) => replaceIn(d, "platforms/student/services/student/functions/build-student-record.yaml", "type: function\n", "type: function\nvisibility: private\n"));
    expect(find(svc, "takes no visibility")).toMatchObject({ severity: "error" });
  });
});

describe("what each page shows", () => {
  const ids = (r: Parameters<typeof pageView>[1]) => pageView(m, r)!.graph!.nodes.map((n) => n.id);

  it("keeps service-only things off the platform page, and shows the platform's libraries", () => {
    const platform = ids({ view: "platform", platform: "student" });
    expect(platform).toContain(nodeId.library("student/lib/student-shared"));
    for (const hidden of [nodeId.library("student/student/lib/student-rules"), nodeId.fn(SVC_LIB_FN), nodeId.dep(SVC_RES), nodeId.fn("student/student/fn/build-student-record")])
      expect(platform).not.toContain(hidden);
  });

  it("shows a service its own libraries, resources and functions", () => {
    const service = ids({ view: "service", platform: "student", service: "student" });
    for (const shown of [nodeId.library("student/student/lib/student-rules"), nodeId.fn(SVC_LIB_FN), nodeId.dep(SVC_RES), nodeId.fn("student/student/fn/build-student-record")])
      expect(service).toContain(shown);
  });

  it("draws only global libraries on the home page", () => {
    const home = ids({ view: "home" });
    expect(home).toContain(nodeId.library("lib/shared"));
    expect(home).not.toContain(nodeId.library("student/lib/student-shared"));
  });

  it("lists only the functions of global libraries in the catalogue", () => {
    const names = functionCatalogue(m).owners.flatMap((o) => o.functions.map((f) => f.title));
    expect(names).toContain("normalizeEmail");
    for (const hidden of ["checkAge", "schoolDay", "buildStudentRecord"]) expect(names).not.toContain(hidden);
  });

  it("gives library functions breadcrumbs that follow their folders", () => {
    const crumbs = (owner: string, fn: string) => pageView(m, { view: "function", owner, fn })!.crumbs.map((c) => c.label);
    expect(crumbs("student/student/lib/student-rules", "check-age")).toEqual(["Platforms", "Student Platform", "Student Service", "Student rules", "checkAge"]);
    expect(crumbs("student/lib/student-shared", "school-day")).toEqual(["Platforms", "Student Platform", "Student shared", "schoolDay"]);
  });
});

describe("reach chips", () => {
  it.each([
    ["lib/shared/validate-uuid", "global"],
    [PLT_LIB_FN, "platform"],
    [SVC_LIB_FN, "service"],
    ["student/student/fn/build-student-record", "service"],
    [SVC_RES, "service"],
    ["student/res/student-db", undefined],
    ["student/lib/student-shared", "platform"],
  ])("%s reaches %s", (a, reach) => expect(reachOf(m.entities[a])).toBe(reach));
});

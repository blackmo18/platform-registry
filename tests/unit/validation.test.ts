import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Feature, Model } from "@/core/model/types";
import { loadVariant, replaceIn } from "./helpers";

const ENROLL = "platforms/school/services/roster/features/enroll/v1/feature.yaml";
const errors = (m: Model) => m.diagnostics.filter((d) => d.severity === "error");
const find = (m: Model, text: string) => m.diagnostics.find((d) => `${d.message} ${d.hint ?? ""}`.includes(text));

/** Every case: a broken copy of the sample must be reported with its file and line, never crash or load silently. */
describe("validation", () => {
  it("flags a reference to a file that does not exist, with the expected path, a suggestion and the create command", async () => {
    const m = await loadVariant((d) => replaceIn(d, ENROLL, "to: roster-db", "to: roster-dbb"));
    const d = find(m, "roster-dbb");
    expect(d).toMatchObject({ severity: "error", file: ENROLL, group: "Missing files" });
    expect(d!.line).toBeGreaterThan(1);
    expect(`${d!.message} ${d!.hint}`).toContain("platforms/school/resources/roster-dbb/v0/resource.yaml");
    expect(`${d!.message} ${d!.hint}`).toContain("roster-db");
    expect(`${d!.message} ${d!.hint}`).toContain("npm run new -- resource");
  });

  it("warns when a feature calls a resource its service does not list under uses, once per target, at the call", async () => {
    const m = await loadVariant((d) => replaceIn(d, "platforms/student/services/student/service.yaml", "  - to: notifications-topic\n    how: publish student-changed\n", ""));
    const ds = m.diagnostics.filter((x) => x.message.includes("does not list student/res/notifications-topic"));
    expect(ds).toHaveLength(1);
    expect(ds[0]).toMatchObject({ severity: "warning", file: "platforms/student/services/student/features/register/v2/feature.yaml" });
    expect(ds[0].hint).toContain("platforms/student/services/student/service.yaml");
  });

  it("counts a call to another service's feature as a use of that service", async () => {
    const m = await loadVariant(async () => {});
    expect(m.diagnostics.filter((x) => x.message.includes("under uses"))).toEqual([]);
  });

  describe("a short reference that fits more than one thing (review 3.1)", () => {
    // What npm run new does: the file in its line folder, and the line listed in platform.yaml.
    const addSchoolsDb = async (dir: string) => {
      await mkdir(path.join(dir, "platforms/school/resources/schools/v1"), { recursive: true });
      await writeFile(path.join(dir, "platforms/school/resources/schools/v1/resource.yaml"), "apiVersion: registry/v1\nkind: resource\nid: schools\nversion: 1.0.0\nstatus: live\nname: Schools DB\ntype: database\n");
      await replaceIn(dir, "platforms/school/platform.yaml", "resources:\n", "resources:\n  schools: v1\n");
    };
    const ambiguous = (m: Model) => m.diagnostics.filter((d) => /could mean/.test(d.message));

    // Every short "schools" in the School platform: two services and two of their features.
    const REFS = [
      "platforms/school/services/admins/features/add/v1/feature.yaml",
      "platforms/school/services/admins/service.yaml",
      "platforms/school/services/roster/features/enroll/v1/feature.yaml",
      "platforms/school/services/roster/service.yaml",
    ];

    it("warns at each reference when a new file gives it a second meaning, naming both and how to say each", async () => {
      const m = await loadVariant(addSchoolsDb);
      expect(ambiguous(m).map((d) => d.file).sort()).toEqual(REFS);
      const d = ambiguous(m).find((x) => x.file === "platforms/school/services/roster/service.yaml")!;
      expect(d).toMatchObject({ severity: "warning", line: 16 });
      expect(d.message).toBe('uses "schools" could mean school/res/schools (resource) or school/schools (service). It is read as school/res/schools.');
      expect(d.hint).toBe('Say which one: "res/schools" or "school/schools".');
    });

    it("cannot change what a reference means while the new file is not listed: it is just not loaded", async () => {
      const m = await loadVariant(async (dir) => {
        await addSchoolsDb(dir);
        await replaceIn(dir, "platforms/school/platform.yaml", "  schools: v1\n", "");
      });
      expect(ambiguous(m)).toEqual([]);
      expect(m.diagnostics.find((d) => /school\/res\/schools is not loaded/.test(d.message))?.severity).toBe("error");
      const enroll = m.entities["school/roster/enroll"] as Feature;
      expect(enroll.steps.flatMap((st) => st.calls).filter((c) => c.ref === "schools").map((c) => c.to)).toEqual(["school/schools"]);
    });

    it("is quiet once each reference says which one", async () => {
      const m = await loadVariant(async (dir) => {
        await addSchoolsDb(dir);
        for (const file of REFS) await replaceIn(dir, file, "to: schools\n", "to: school/schools\n");
      });
      expect(ambiguous(m)).toEqual([]);
      expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    });

    it("is quiet for a reference with one match, as in the sample", async () => {
      expect(ambiguous(await loadVariant(async () => {}))).toEqual([]);
    });
  });

  it("finds a call to a feature whose address sorts after the caller's", async () => {
    // fees/… is linked before student/…; the call must not depend on that order.
    const m = await loadVariant((dir) => replaceIn(dir, "platforms/fees/services/payments/features/create-payment/v1/feature.yaml", "to: student/student\n", "to: student/student/register\n"));
    const step = (m.entities["fees/payments/create-payment"] as Feature).steps.find((st) => st.id === "check-student")!;
    expect(step.calls[0].to).toBe("student/student/register");
    expect(m.diagnostics.filter((d) => d.file.includes("create-payment") && d.severity === "error")).toEqual([]);
  });

  it("flags a deleted file every other file still refers to", async () => {
    const m = await loadVariant((d) => rm(path.join(d, "platforms/school/resources/roster-db"), { recursive: true }));
    const refs = m.diagnostics.filter((x) => x.message.includes("roster-db") && x.severity === "error");
    expect(new Set(refs.map((x) => x.file)).size).toBeGreaterThan(1);
  });

  it.each([
    ["a missing required key", "owner: School data team", "", "owner"],
    ["a misspelt key", "owner: School data team", "ownr: School data team", "ownr"],
    ["a bad version", "version: 1.0.0", "version: one", "semantic version"],
    ["a wrong apiVersion", "apiVersion: registry/v1", "apiVersion: registry/v0", "apiVersion"],
    ["an id that does not match the file name", "id: school", "id: schools", "schools"],
  ])("rejects %s", async (_name, from, to, text) => {
    const m = await loadVariant((d) => replaceIn(d, "platforms/school/platform.yaml", from, to));
    const file = "platforms/school/platform.yaml";
    const d = m.diagnostics.find((x) => x.file === file && `${x.message} ${x.hint ?? ""}`.includes(text));
    expect(d).toMatchObject({ severity: "error", file });
  });

  it("rejects an operationId that is not in the contract, suggesting the right one", async () => {
    const m = await loadVariant((d) => replaceIn(d, ENROLL, "http: enrollRoster", "http: enrolRoster"));
    expect(`${find(m, "enrolRoster")?.message} ${find(m, "enrolRoster")?.hint}`).toContain("enrollRoster");
  });

  const FILTER = "platforms/student/services/student/features/filter/v1/feature.yaml";

  it("rejects two step groups with the same name", async () => {
    const m = await loadVariant((d) => replaceIn(d, FILTER, "group: Return result", "group: Data persistence"));
    expect(find(m, "Data persistence")).toMatchObject({ severity: "error", file: FILTER });
  });

  it.each([
    ["a misspelt key in a grouped step", "label: Build query", "lable: Build query", "lable"],
    ["a misspelt key on a group", "description: Pages the rows", "descripton: Pages the rows", "descripton"],
    ["a bad step kind inside a group", "kind: processing", "kind: procesing", "processes.0.steps.2.kind"],
  ])("names %s, with its line", async (_name, from, to, text) => {
    const m = await loadVariant((d) => replaceIn(d, FILTER, from, to));
    const d = m.diagnostics.find((x) => x.file === FILTER && x.message.includes(text));
    expect(d).toMatchObject({ severity: "error" });
    expect(d!.line).toBeGreaterThan(8);
  });

  it("rejects duplicate step ids", async () => {
    const m = await loadVariant((d) => replaceIn(d, ENROLL, "id: check-school", "id: validate-input"));
    expect(find(m, "validate-input")).toMatchObject({ severity: "error", file: ENROLL });
  });

  it("rejects a call to another service's function", async () => {
    const m = await loadVariant((d) => replaceIn(d, ENROLL, "to: roster-db", "to: student/student/fn/build-student-record"));
    expect(find(m, "is a function of student/student")).toMatchObject({ severity: "error", file: ENROLL });
  });

  it("rejects a file whose kind does not match its folder", async () => {
    const m = await loadVariant((d) => replaceIn(d, "platforms/school/resources/roster-db/v1/resource.yaml", "kind: resource", "kind: service"));
    expect(errors(m).some((x) => x.file === "platforms/school/resources/roster-db/v1/resource.yaml")).toBe(true);
  });

  it("reports a service folder without service.yaml and the files it orphans", async () => {
    const m = await loadVariant((d) => rm(path.join(d, "platforms/school/services/roster/service.yaml")));
    expect(find(m, "service.yaml")).toBeTruthy();
  });

  it("reports a file in an unknown place", async () => {
    const m = await loadVariant(async (d) => {
      await mkdir(path.join(d, "platforms/school/misc"), { recursive: true });
      await writeFile(path.join(d, "platforms/school/misc/notes.yaml"), "a: 1\n");
    });
    expect(m.diagnostics.some((x) => x.file === "platforms/school/misc/notes.yaml")).toBe(true);
  });

  it("rejects an invalid OpenAPI contract", async () => {
    const m = await loadVariant((d) => replaceIn(d, "platforms/school/services/roster/contracts/v1/api.openapi.yaml", "openapi:", "openapix:"));
    expect(m.diagnostics.some((x) => x.file === "platforms/school/services/roster/contracts/v1/api.openapi.yaml" && x.severity === "error")).toBe(true);
  });

  it("rejects YAML that does not parse", async () => {
    const m = await loadVariant((d) => replaceIn(d, ENROLL, "processes:", "processes: ["));
    expect(errors(m).some((x) => x.file === ENROLL)).toBe(true);
  });
});

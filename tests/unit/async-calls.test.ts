import { describe, expect, it } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { featureSpec } from "@/core/graph/views/feature";
import { briefMarkdown, featureBrief } from "@/core/context";
import type { Feature, Model } from "@/core/model/types";
import { loadVariant, replaceIn } from "./helpers";

const REGISTER = "platforms/student/services/student/features/register/v2/feature.yaml";
const find = (m: Model, text: string) => m.diagnostics.find((d) => `${d.message} ${d.hint ?? ""}`.includes(text));
const numbers = (m: Model) => Object.fromEntries((m.entities["student/student/register"] as Feature).steps.map((s) => [s.id, s.number]));

/** register v2 with step 3 starting Get Additional Data without waiting, and nothing handed back. */
const asyncRegister = async (d: string) => {
  await replaceIn(d, REGISTER, "        gets: StudentRecord\n", "        async: true\n");
  await replaceIn(d, REGISTER, "    out: [StudentRecord]\n    calls:\n      - to: get-additional-data", "    calls:\n      - to: get-additional-data");
  await replaceIn(d, REGISTER, "    out:\n      StudentRecord: build-record # returned to the step that calls the group, from this step\n", "");
};

describe("calls to a group: sync or async", () => {
  it("numbers a called group's steps under the step that calls it", async () => {
    const m = await loadVariant(async () => {});
    expect(numbers(m)).toEqual({
      "validate-input": "1", "check-duplicate": "2", "add-school-details": "3", "resolve-school": "3.1", "build-record": "3.2",
      "save-student": "4", "publish-event": "5", respond: "6", "reject-duplicate": "7",
    });
  });

  it("keeps those numbers wherever the group sits in the file", async () => {
    const m = await loadVariant(async (d) => {
      const file = path.join(d, REGISTER);
      const s = await readFile(file, "utf8");
      const start = s.indexOf("  # A group works like a function");
      const end = s.indexOf("  - group: Persistence and Response");
      await writeFile(file, s.slice(0, start) + s.slice(end) + s.slice(start, end));
    });
    expect(numbers(m)).toMatchObject({ "resolve-school": "3.1", "build-record": "3.2", "save-student": "4", "reject-duplicate": "7" });
    // Old links named the place in the file; they still lead to the step.
    const s = featureSpec(m, m.entities["student/student/register"] as Feature);
    expect(s.aliases["process_9_build-record"]).toBe("process:build-record");
  });

  it("refuses gets: on an async call: nothing comes back", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        gets: StudentRecord\n", "        gets: StudentRecord\n        async: true\n"));
    expect(find(m, `with async: true, so nothing comes back, but the call says gets: "StudentRecord"`)).toMatchObject({ severity: "error", file: REGISTER });
  });

  it("reports a later step that needs what an async group would have made", async () => {
    const m = await loadVariant(asyncRegister);
    expect(find(m, `group "persistence-and-response" takes in StudentRecord, but not every path to it hands that on`)).toMatchObject({ severity: "error" });
  });

  it("warns about effect: on a call to a group, which it doesn't use", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        gets: StudentRecord\n", "        gets: StudentRecord\n        effect: create\n"));
    expect(find(m, `calls group "get-additional-data" with effect: create, which a call to a group doesn't use`)).toMatchObject({ severity: "warning" });
  });

  it("refuses async: on a call to anything but a group of the process", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "            gets: School | miss\n", "            gets: School | miss\n            async: true\n"));
    expect(find(m, `with async: true, which is only for a call to a group of this feature`)).toMatchObject({ severity: "error" });
  });

  it("warns when two steps call the same group", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        kind: response\n        label: Respond\n", "        kind: response\n        label: Respond\n        calls:\n          - to: get-additional-data\n"));
    expect(find(m, `Group "get-additional-data" is called by more than one step ("add-school-details", "respond")`)).toMatchObject({ severity: "warning" });
  });

  it("marks an async call on the caller and the group, and says so in their cards and the brief", async () => {
    const m = await loadVariant(asyncRegister);
    const s = featureSpec(m, m.entities["student/student/register"] as Feature);
    const step = s.process.steps.find((x) => x.id === "process:add-school-details")!.data;
    const group = s.process.groups.find((x) => x.id === "get-additional-data")!.data;
    expect(step.async).toBe(true);
    expect(step.sub).toBe("ValidRequest → nothing back");
    expect(step.info.how).toContain("Starts Get Additional Data in the background and goes on at once: nothing comes back from it.");
    expect(group.async).toBe(true);
    expect(group.info.how).toMatch(/^Started by 3\. Add school details with ValidRequest, without waiting\./);
    expect(group.info.how).toContain("Nothing comes back: 3. Add school details has already gone on");
    const md = briefMarkdown(featureBrief(m, "student/student/register"));
    expect(md).toContain("[async] 3. Add school details starts Get Additional Data without waiting: cover what happens when it fails");
    // 3.1 Resolve school's rules say what a 404 or a timeout does, so there is no gap here.
    expect(md).not.toContain("none of its steps says what happens when it fails");
  });

  it("asks for a failure path when an async group says nothing about failing", async () => {
    const m = await loadVariant(async (d) => {
      await asyncRegister(d);
      await replaceIn(d, REGISTER, "          - 404 → stop with 422\n          - Timeout 2 s → stop with 503\n", "");
      await replaceIn(d, REGISTER, "School { id, name, address } | 404", "School { id, name, address }");
    });
    const md = briefMarkdown(featureBrief(m, "student/student/register"));
    expect(md).toContain("Get Additional Data is started with async: true, and none of its steps says what happens when it fails.");
  });

  it("shows no mark on a sync call", async () => {
    const m = await loadVariant(async () => {});
    const s = featureSpec(m, m.entities["student/student/register"] as Feature);
    expect(s.process.steps.find((x) => x.id === "process:add-school-details")!.data.async).toBeUndefined();
    expect(s.process.groups.find((x) => x.id === "get-additional-data")!.data.async).toBeUndefined();
    expect(s.process.steps.find((x) => x.id === "process:add-school-details")!.data.info.how).toContain("Calls Get Additional Data and waits for it to hand back StudentRecord.");
  });
});

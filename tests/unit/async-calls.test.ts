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

/** register v2 with "Publish event" calling a parallel group of two publishes instead of publishing itself. */
const PARALLEL_GROUP = `  - group: Publish events
    id: publish-events
    parallel: true
    in: [SavedStudent]
    steps:
      - id: to-student-events
        kind: messaging
        label: To student events
        does: Publishes student.registered.
        in: [SavedStudent]
        calls:
          - to: student-events
            sends: student.registered { studentId }
            gets: ack
      - id: to-notifications
        kind: messaging
        label: To notifications
        does: Publishes student-changed.
        in: [SavedStudent]
        calls:
          - to: notifications-topic
            sends: student-changed { studentId }
            gets: MessageId
`;
const parallelRegister = (more: (yaml: string) => string = (y) => y) => async (d: string) => {
  const file = path.join(d, REGISTER);
  let y = await readFile(file, "utf8");
  const from = y.indexOf("        calls:\n          - async: true\n            to: student-events");
  const to = y.indexOf("      - id: respond");
  if (from < 0 || to < 0) throw new Error("register v2 changed: update parallelRegister");
  y = y.slice(0, from) + "        calls:\n          - to: publish-events\n" + y.slice(to) + PARALLEL_GROUP;
  await writeFile(file, more(y));
};
const featureOf = (m: Model) => m.entities["student/student/register"] as Feature;
const errorsIn = (m: Model) => m.diagnostics.filter((d) => d.file.endsWith("register/v2/feature.yaml"));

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

describe("async calls to anything, and parallel groups", () => {
  it("lets a step publish without waiting, keeping what the target answers", async () => {
    const m = await loadVariant(async () => {});
    expect(errorsIn(m)).toEqual([]);
    const s = featureSpec(m, featureOf(m));
    const step = s.process.steps.find((x) => x.id === "process:publish-event")!.data;
    expect(step.async).toBe(true);
    expect(step.info.how).toMatch(/Publishes to .+ without waiting \(it answers ack \{ partition, offset \}, but nobody waits for it\)\./);
    expect(step.info.table!.rows.map((r) => r[3])).toEqual(["not waited for: ack { partition, offset }", "not waited for: MessageId", "not waited for: 2xx from each subscriber"]);
    const md = briefMarkdown(featureBrief(m, "student/student/register"));
    expect(md).toMatch(/\[async\] 5\. Publish event sends to .+ without waiting: cover what happens when it fails/);
    expect(md).toMatch(/\[async-no-failure-path\] 5\. Publish event sends to .+ with async: true, and nothing says what happens when that fails/);
  });

  it("drops the failure gap when the step says what a failure does", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        does: Tells other systems a student was registered.\n", "        does: Tells other systems a student was registered.\n        rules:\n          - A failed publish is retried from the outbox\n"));
    expect(briefMarkdown(featureBrief(m, "student/student/register"))).not.toContain("async-no-failure-path");
  });

  it("runs a parallel group's steps side by side, each with the group's in", async () => {
    const m = await loadVariant(parallelRegister());
    expect(errorsIn(m)).toEqual([]);
    const f = featureOf(m);
    expect(f.groups.find((g) => g.id === "publish-events")!.parallel).toBe(true);
    // No order inside: neither step flows to the other.
    expect(f.flow.filter((l) => l.from === "to-student-events" || l.from === "to-notifications")).toEqual([]);
    expect(Object.fromEntries(f.steps.filter((x) => x.group === "publish-events").map((x) => [x.id, x.number]))).toEqual({ "to-student-events": "5.1", "to-notifications": "5.2" });
    const s = featureSpec(m, f);
    const group = s.process.groups.find((x) => x.id === "publish-events")!.data;
    expect(group.parallel).toBe(true);
    expect(group.info.how).toContain("Its 2 steps run side by side, each with SavedStudent; the group is done when all have finished.");
    expect(s.process.steps.find((x) => x.id === "process:to-notifications")!.data.info.how).toContain("Runs side by side with 5.1 To student events, so it uses nothing they make.");
    expect(briefMarkdown(featureBrief(m, "student/student/register"))).toContain("[parallel] Publish events runs 2 steps side by side: cover one failing while the others succeed");
  });

  it("does not let a step of a parallel group use what a sibling makes", async () => {
    const m = await loadVariant(parallelRegister((y) => y.replace("            gets: ack\n", "            gets: ack\n        out: [Ack]\n").replace("        label: To notifications\n        does: Publishes student-changed.\n        in: [SavedStudent]\n", "        label: To notifications\n        does: Publishes student-changed.\n        in: [SavedStudent, Ack]\n")));
    expect(find(m, `step "to-notifications" takes in Ack, but not every path to it hands that on.`)).toMatchObject({ severity: "error" });
  });

  it("refuses next: inside a parallel group, and warns on one step or nothing to wait for", async () => {
    const linked = await loadVariant(parallelRegister((y) => y.replace("            gets: ack\n", "            gets: ack\n        next:\n          - to: to-notifications\n")));
    expect(find(linked, `Step "to-student-events" is in parallel group "publish-events", whose steps run side by side, but it says next:.`)).toMatchObject({ severity: "error" });
    const one = await loadVariant(parallelRegister((y) => y.slice(0, y.indexOf("      - id: to-notifications"))));
    expect(find(one, `Group "publish-events" is parallel but has one step`)).toMatchObject({ severity: "warning" });
    const none = await loadVariant(parallelRegister((y) => y.replace("          - to: student-events\n", "          - to: student-events\n            async: true\n").replace("          - to: notifications-topic\n", "          - to: notifications-topic\n            async: true\n")));
    expect(find(none, `Group "publish-events" is parallel, but every call in it says async: true`)).toMatchObject({ severity: "warning" });
  });

  it("refuses parallel: and async: on a step, and says where they go", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        label: Publish event\n", "        label: Publish event\n        parallel: true\n"));
    expect(find(m, "Only a group can run its steps side by side: put the steps in a group with parallel: true.")).toMatchObject({ severity: "error" });
    const onStep = await loadVariant((d) => replaceIn(d, REGISTER, "        label: Publish event\n", "        label: Publish event\n        async: true\n"));
    expect(find(onStep, "async goes on a call: on the call that starts this group, or on a call inside the step.")).toMatchObject({ severity: "error" });
  });
});

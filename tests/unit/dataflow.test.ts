import { describe, expect, it } from "vitest";
import { ArchitectureLoader } from "@/core/model/load";
import { featureSpec } from "@/core/graph/views/feature";
import { briefMarkdown, featureBrief } from "@/core/context";
import type { Feature } from "@/core/model/types";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const REGISTER = "platforms/student/services/student/features/register/v2/feature.yaml";
const PAY = "platforms/fees/services/payments/features/create-payment/v1/feature.yaml";
const load = async () => (await new ArchitectureLoader(SAMPLE).load()).model;
const textWarnings = (m: Awaited<ReturnType<typeof load>>) => m.diagnostics.filter((d) => d.severity === "warning" && /as text/.test(d.message));

describe("data flow", () => {
  it("knows who makes each name a step takes in: the entry, an earlier step, or the group's in", async () => {
    const f = (await load()).entities["student/student/register"] as Feature;
    expect(f.dataflow.needs["validate-input"]).toEqual({ request: ["entry"] });
    expect(f.dataflow.needs["add-school-details"]).toEqual({ ValidRequest: ["validate-input"] });
    expect(f.dataflow.needs["build-record"]).toEqual({ ValidRequest: ["in:get-additional-data"], School: ["resolve-school"] });
    expect(f.dataflow.needs["persistence-and-response"]).toEqual({ StudentRecord: ["add-school-details"] });
    expect(f.dataflow.unchecked).toEqual([]);
  });

  it("names every maker when two paths hand on the same name", async () => {
    const m = await loadVariant((d) =>
      replaceIn(d, PAY, "        in: [ValidRequest]\n        calls:", "        in: [ValidRequest]\n        out: [ValidRequest]\n        calls:"),
    );
    // check-student hands ValidRequest on again: it keeps who made it.
    expect((m.entities["fees/payments/create-payment"] as Feature).dataflow.needs["save-pending"]).toEqual({ ValidRequest: ["validate-input"] });
  });

  it("warns on in or out written as text, except the last step's reply", async () => {
    expect(textWarnings(await load())).toEqual([]);
    const m = await loadVariant((d) => replaceIn(d, PAY, "        in: [PaymentRow]", "        in: payment row"));
    const w = textWarnings(m);
    expect(w).toHaveLength(1);
    expect(w[0].message).toMatch(/step "create-intent" writes its in as text \("payment row"\)/);
    expect(w[0].hint).toMatch(/in: \[PaymentRow\]/);
    expect((m.entities["fees/payments/create-payment"] as Feature).dataflow.unchecked).toEqual(["create-intent"]);
  });

  it("doesn't warn on text in an archived line", async () => {
    const V1 = REGISTER.replace("/v2/", "/v1/");
    const m = await loadVariant(async (d) => {
      await replaceIn(d, V1, "        in: [SavedStudent]", "        in: saved student");
      await replaceIn(d, V1, "status: deprecated", "status: archived");
    });
    expect(textWarnings(m)).toEqual([]);
  });

  describe("a group's in", () => {
    const unused = (m: Awaited<ReturnType<typeof load>>) => m.diagnostics.filter((d) => /which none of its steps takes in/.test(d.message));

    it("warns about a name no step takes in, at the group", async () => {
      expect(unused(await load())).toEqual([]);
      const m = await loadVariant(async (d) => {
        await replaceIn(d, REGISTER, /(id: get-additional-data\n(?:.*\n)*?    in: )\[ValidRequest\]/, "$1[ValidRequest, request]");
      });
      expect(unused(m)).toMatchObject([{ severity: "warning", file: REGISTER, message: 'group "get-additional-data" takes in request, which none of its steps takes in.' }]);
    });

    it("does not count a name the group returns", async () => {
      const add = (d: string) => replaceIn(d, REGISTER, /(id: get-additional-data\n(?:.*\n)*?    in: )\[ValidRequest\]/, "$1[ValidRequest, request]");
      const returned = await loadVariant(async (d) => {
        await add(d);
        await replaceIn(d, REGISTER, "StudentRecord: build-record", "StudentRecord: build-record\n      request: in");
      });
      expect(unused(returned)).toEqual([]);
    });

    it("says to add a missing name to the group's in when the group is what keeps it out", async () => {
      const m = await loadVariant((d) => replaceIn(d, REGISTER, "        in: [ValidRequest, School]", "        in: [ValidRequest, School, request]"));
      const missing = m.diagnostics.find((d) => /step "build-record" takes in request/.test(d.message))!;
      expect(missing.hint).toMatch(/Its steps see only what group "get-additional-data" takes in: add request to the group's in:\.$/);
      const nowhere = await loadVariant((d) => replaceIn(d, REGISTER, "        in: [ValidRequest, School]", "        in: [ValidRequest, School, Nothing]"));
      expect(nowhere.diagnostics.find((d) => /takes in Nothing/.test(d.message))!.hint).toMatch(/add Nothing to the group's in:, and to an out: before the group/);
    });
  });

  it("explains a group in its card: who calls it, what each step makes, and what it returns", async () => {
    const m = await load();
    const s = featureSpec(m, m.entities["student/student/register"] as Feature);
    const g = s.process.groups.find((x) => x.id === "get-additional-data")!.data.info!;
    expect(g.how).toBe(
      "Called by 3. Add school details with ValidRequest. 3.1 Resolve school makes School from ValidRequest. 3.2 Build record makes StudentRecord from ValidRequest and School. It returns StudentRecord from 3.2 Build record.",
    );
    // The ladder shows in and out, so the rows don't repeat them; the sentence stays for the brief.
    expect(g.rows!.map(([k]) => k)).toEqual(["Group id", "Final", "Function"]);
  });

  describe("the ladder in the details box", () => {
    const spec = async () => {
      const m = await load();
      return featureSpec(m, m.entities["student/student/register"] as Feature);
    };
    const step = (s: Awaited<ReturnType<typeof spec>>, id: string) => s.process.steps.find((x) => x.id === `process:${id}`)!.data.info!;
    const group = (s: Awaited<ReturnType<typeof spec>>, id: string) => s.process.groups.find((x) => x.id === id)!.data.info!;

    it("lays a called group out as in, each step's takes and makes, and out back to its caller", async () => {
      const l = group(await spec(), "get-additional-data").ladder!;
      const caller = { label: "3. Add school details", href: "#process:add-school-details" };
      expect(l.in).toEqual({ names: [{ name: "ValidRequest" }], from: [caller] });
      expect(l.steps).toEqual([
        { ref: { label: "3.1 Resolve school", href: "#process:resolve-school" }, kind: "integration", takes: [{ name: "ValidRequest" }], makes: [{ name: "School", kind: "integration" }], mode: "sync" },
        // School is coloured like the step that made it.
        { ref: { label: "3.2 Build record", href: "#process:build-record" }, kind: "transform", takes: [{ name: "ValidRequest" }, { name: "School", kind: "integration" }], makes: [{ name: "StudentRecord", kind: "transform" }], mode: "sync" },
      ]);
      expect(l.out).toEqual({ names: [{ name: "StudentRecord", kind: "transform" }], to: [caller] });
      // Final and fn are in their rows, so no chips.
      expect(l.chips).toEqual([]);
      // Called, not reached by a link: nothing under Next.
      expect(l.next).toBeUndefined();
      expect(l.comesFrom).toEqual([]);
    });

    it("lists a step's calls in order, each sync or async, and its branch as a Next table with the fall-through", async () => {
      const info = step(await spec(), "check-duplicate");
      const l = info.ladder!;
      expect(l.calls).toEqual([
        { target: { label: "Registration locks" }, effect: "updates", mode: "sync" },
        { target: { label: "Student DB" }, effect: "reads", as: "lookup", mode: "sync" },
      ]);
      expect(l.out.names).toEqual([{ name: "ValidRequest", note: "passed on" }]);
      expect(l.next).toEqual({
        on: "lookup",
        arms: [
          { when: "1 row", to: { label: "7. Reject duplicate", href: "#process:reject-duplicate" } },
          // No else: the step is its group's last, so it goes on from the group, in order.
          { when: "otherwise", to: { label: "3. Add school details", href: "#process:add-school-details" }, inOrder: true },
        ],
      });
      expect(l.comesFrom).toEqual([{ label: "1. Validate input", href: "#process:validate-input" }]);
      // What it changes is in its calls, so no chips.
      expect(l.chips).toEqual([]);
      // The ladder names every flow link, so the link chips and the Takes in / Hands on rows go.
      expect(info.links).toBeUndefined();
      expect(info.rows!.map(([k]) => k)).toEqual(["Step id"]);
    });

    it("marks an async, parallel group: each step's own mode, and nothing comes back", async () => {
      // register, with its three publishes moved into a parallel group it starts without waiting.
      const topics = "            to: student-events\n            sends: student.registered { studentId, schoolId, occurredAt }\n            gets: ack { partition, offset }\n          - async: true\n            to: notifications-topic\n            sends: \"student-changed { studentId, schoolId, change: registered }\"\n            gets: MessageId\n          - async: true\n            to: ev/registration-notice\n            sends: \"POST registration-notice { studentId, schoolId }\"\n            gets: 2xx from each subscriber\n";
      const publish = (id: string, call: string) => `      - id: ${id}\n        kind: messaging\n        label: ${id}\n        calls:\n          - ${call}\n`;
      const m = await loadVariant(async (d) => {
        await replaceIn(d, REGISTER, topics, "            to: notify-all\n            sends: SavedStudent\n");
        await replaceIn(d, REGISTER, "  - id: reject-duplicate\n", `  - id: notify-all\n    group: Notify all\n    in: [SavedStudent]\n    parallel: true\n    steps:\n${publish("notify-events", "{ to: student-events, async: true }")}${publish("notify-topic", "{ to: notifications-topic }")}${publish("notify-webhook", "{ to: ev/registration-notice, async: true }")}  - id: reject-duplicate\n`);
      });
      expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      const s = featureSpec(m, m.entities["student/student/register"] as Feature);
      const l = group(s, "notify-all").ladder!;
      expect(l.parallel).toBe(true);
      expect(l.steps!.map((x) => x.mode)).toEqual(["async", "sync", "async"]);
      expect(l.in.note).toBe("without waiting");
      expect(l.out).toEqual({ names: [], to: [], note: "nothing: 5. Publish event has gone on" });
      // Async is in the in and out rows; parallel is said nowhere else.
      expect(l.chips).toEqual([{ tone: "parallel", text: "Parallel · all must finish" }]);
      // The caller starts it: an async call to a group.
      expect(step(s, "publish-event").ladder!.calls).toEqual([{ target: { label: "Notify all", href: "#group:steps-notify-all" }, effect: "starts", mode: "async" }]);
    });

    it("has no ladder for a step whose in or out is text, and keeps the sentence and links", async () => {
      const m = await loadVariant((d) => replaceIn(d, PAY, "        in: [PaymentRow]", "        in: payment row"));
      const info = featureSpec(m, m.entities["fees/payments/create-payment"] as Feature).process.steps.find((x) => x.id === "process:create-intent")!.data.info!;
      expect(info.ladder).toBeUndefined();
      expect(info.how).toMatch(/^Data flow not checked/);
      expect(info.rows!.map(([k]) => k)).toEqual(expect.arrayContaining(["Takes in", "Hands on"]));
      expect(info.links?.length).toBeGreaterThan(0);
    });
  });

  it("explains a step: what it needs from whom, and when it only runs after another", async () => {
    const m = await load();
    const s = featureSpec(m, m.entities["student/student/register"] as Feature);
    const how = (id: string) => s.process.steps.find((x) => x.id === `process:${id}`)!.data.info!.how;
    expect(how("build-record")).toBe("Needs ValidRequest from the group's in and School from 3.1 Resolve school. Hands on StudentRecord, which the group returns.");
    expect(how("respond")).toMatch(/Runs after 5\. Publish event, but uses nothing it makes\./);
    expect(how("reject-duplicate")).toMatch(/Runs after 2\. Check duplicate when 1 row\./);
  });

  it("says plainly when a step's data flow is not checked", async () => {
    const m = await loadVariant((d) => replaceIn(d, PAY, "        in: [PaymentRow]", "        in: payment row"));
    const s = featureSpec(m, m.entities["fees/payments/create-payment"] as Feature);
    expect(s.process.steps.find((x) => x.id === "process:create-intent")!.data.info!.how).toMatch(/^Data flow not checked/);
  });

  it("puts the data flow and each real dependency in the brief", async () => {
    const md = briefMarkdown(featureBrief(await load(), "student/student/register"));
    expect(md).toContain("## Data flow (who makes what each step takes in)");
    expect(md).toContain("- 3.2 Build record takes ValidRequest ← the group's in; School ← 3.1 Resolve school");
    expect(md).toContain("[dependency] 3.2 Build record depends on School from 3.1 Resolve school: cover the case where 3.1 Resolve school has none.");
  });
});

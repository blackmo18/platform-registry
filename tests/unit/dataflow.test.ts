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

  it("explains a group in its card: who calls it, what each step makes, and what it returns", async () => {
    const m = await load();
    const s = featureSpec(m, m.entities["student/student/register"] as Feature);
    const g = s.process.groups.find((x) => x.id === "get-additional-data")!.data.info!;
    expect(g.how).toBe(
      "Called by 3. Add school details with ValidRequest. 3.1 Resolve school makes School from ValidRequest. 3.2 Build record makes StudentRecord from ValidRequest and School. It returns StudentRecord from 3.2 Build record.",
    );
    const rows = Object.fromEntries(g.rows!);
    expect(rows["Takes in"]).toBe("ValidRequest → used by 3.1 Resolve school and 3.2 Build record");
    expect(rows["Hands on"]).toBe("StudentRecord ← 3.2 Build record");
  });

  it("explains a step: what it needs from whom, and when it only runs after another", async () => {
    const m = await load();
    const s = featureSpec(m, m.entities["student/student/register"] as Feature);
    const how = (id: string) => s.process.steps.find((x) => x.id === `process:${id}`)!.data.info!.how;
    expect(how("build-record")).toBe("Needs ValidRequest from the group's in and School from 3.1 Resolve school. Hands on StudentRecord, which the group returns.");
    expect(how("respond")).toMatch(/Runs after 5\. Publish event, but uses nothing it makes\./);
    expect(how("reject-duplicate")).toMatch(/Runs after 2\. Check duplicate when idNumber already registered\./);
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

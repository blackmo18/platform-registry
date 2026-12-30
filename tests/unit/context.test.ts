import { describe, expect, it } from "vitest";
import { briefMarkdown, featureBrief } from "@/core/context";
import { ArchitectureLoader } from "@/core/model/load";
import { scaffold } from "../../scripts/scaffold";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const REGISTER = "platforms/student/services/student/features/register/v2/feature.yaml";
const kinds = (b: ReturnType<typeof featureBrief>) => b.gaps.map((g) => g.kind);

describe("feature brief (npm run context)", async () => {
  const m = (await new ArchitectureLoader(SAMPLE).load()).model;
  const b = featureBrief(m, "student/student/register");

  it("traces every contract error to the steps that answer it", () => {
    const errors = b.scenarios.filter((s) => s.kind === "error").map((s) => s.text);
    expect(errors).toEqual([
      expect.stringMatching(/^400 .*Produced by: validate-input\.$/),
      expect.stringMatching(/^409 .*Produced by: check-duplicate, reject-duplicate\.$/),
      expect.stringMatching(/^422 .*Produced by: resolve-school\.$/),
      expect.stringMatching(/^503 .*Produced by: resolve-school\.$/),
    ]);
  });

  it("gives a branch one scenario per arm, in order, with the call whose answer decides", () => {
    expect(b.scenarios.filter((s) => s.kind === "branch").map((s) => s.text)).toEqual([
      "When Student DB answers 1 row, check-duplicate goes to reject-duplicate.",
      "Otherwise (none of the above), check-duplicate goes to add-school-details.",
    ]);
  });

  it("without else, names where the flow goes on as a scenario, not a gap", async () => {
    const m2 = await loadVariant((d) => replaceIn(d, REGISTER, "            - else -> add-school-details\n", ""));
    const b2 = featureBrief(m2, "student/student/register");
    expect(b2.scenarios.filter((s) => s.kind === "branch").map((s) => s.text)).toEqual([
      "When Student DB answers 1 row, check-duplicate goes to reject-duplicate.",
      "Otherwise (none of the above), check-duplicate goes on to add-school-details.",
    ]);
    expect(b2.gaps.map((g) => g.text).join("\n")).not.toMatch(/else/);
  });

  it("does not take another service's answer (School | 404) for one of ours", () => {
    expect(kinds(b)).not.toContain("error-not-in-contract");
  });

  it("finds writes left behind by an error only on paths that reach it", () => {
    const left = b.gaps.filter((g) => g.kind === "left-behind").map((g) => g.text);
    expect(left.find((t) => t.startsWith("409 from \"reject-duplicate\""))).toContain("Registration locks");
    // reject-duplicate is written after save-student, but no path from save-student reaches it.
    expect(left.join("\n")).not.toContain("Student DB");
  });

  it("takes a rule on the step that writes as the answer to what is left behind, for that step only", async () => {
    const rule = (d: string) => replaceIn(d, REGISTER, "        does: Rejects an idNumber that is already registered.\n", "        does: Rejects an idNumber that is already registered.\n        rules:\n          - A later failure releases the lock\n");
    expect(kinds(featureBrief(await loadVariant(rule), "student/student/register"))).not.toContain("left-behind");
    const other = await loadVariant(async (d) => {
      await rule(d);
      await replaceIn(d, REGISTER, "          - to: lib/student-rules/check-age\n", "          - to: res/registration-locks\n            sends: SET seen:{idNumber}\n          - to: lib/student-rules/check-age\n");
    });
    expect(kinds(featureBrief(other, "student/student/register"))).toContain("left-behind");
  });

  it("flags a database write and a publish in separate steps, unless an outbox is named", async () => {
    expect(kinds(b)).toContain("dual-write");
    const fixed = await loadVariant((d) => replaceIn(d, REGISTER, "does: Tells other systems a student was registered.", "does: Tells other systems through the outbox."));
    expect(kinds(featureBrief(fixed, "student/student/register"))).not.toContain("dual-write");
  });

  it("reports a contract error no step answers", async () => {
    const v = await loadVariant((d) => replaceIn(d, REGISTER, "- 404 → stop with 422", "- 404 → stop"));
    const g = featureBrief(v, "student/student/register").gaps.find((x) => x.kind === "error-not-produced");
    expect(g?.text).toContain("422");
  });

  it("asks which feature a call reaches when it names only a service that answers with several", async () => {
    const gaps = async (edit: (d: string) => Promise<void>) => featureBrief(await loadVariant(edit), "fees/payments/create-payment").gaps.filter((g) => g.kind === "unnamed-feature");
    expect((await gaps(async () => {})).map((g) => g.text)).toEqual([expect.stringContaining('Step "check-student" calls Student Service without saying which of its 3 features it reaches')]);
    expect(await gaps((d) => replaceIn(d, "platforms/fees/services/payments/features/create-payment/v1/feature.yaml", "to: student/student\n", "to: student/student/find\n"))).toEqual([]);
  });

  it("says when a caller names only the service, so impact on this feature is uncertain", () => {
    expect(b.callers.find((c) => c.includes("fees/payments/create-payment"))).toContain("without naming the feature");
  });

  it("asks for an idempotency key on a one-way entry that has none", async () => {
    const f = "platforms/school/services/roster/features/sync-student/v1/feature.yaml";
    const v = await loadVariant(async (d) => {
      const { readFile, writeFile } = await import("node:fs/promises");
      const p = `${d}/${f}`;
      await writeFile(p, (await readFile(p, "utf8")).replace(/^\s*idempotency:.*\n/m, ""));
    });
    expect(kinds(featureBrief(v, "school/roster/sync-student"))).toContain("no-idempotency");
  });

  it("asks for idempotency only where the entry says a start can repeat, never by protocol name", () => {
    const repeats = Object.values(m.entities).filter((e) => e.kind === "feature").map((f) => [f.entry.badge, f.entry.repeats] as const);
    expect(repeats.filter(([badge]) => badge === "Schedule").every(([, r]) => !r)).toBe(true);
    expect(kinds(featureBrief(m, "fees/reconciliation/nightly-reconcile"))).not.toContain("no-idempotency");
  });

  it("calls a freshly scaffolded feature unfinished, though check passes it", async () => {
    const v = await loadVariant(async (root) => {
      await scaffold({ kind: "feature", address: "school/roster/withdraw", entry: "http:delete", root });
    });
    expect(v.diagnostics).toEqual([]);
    const gaps = featureBrief(v, "school/roster/withdraw").gaps;
    expect(gaps.find((g) => g.kind === "placeholder")?.text).toMatch(/summary.*validate-input.*respond/);
    expect(gaps.map((g) => g.kind)).toContain("no-errors");
    expect(kinds(b)).not.toContain("placeholder");
  });

  it("renders Markdown with the checklist and the gaps, and refuses an address that is not a feature", () => {
    const md = briefMarkdown(b);
    expect(md).toContain("## What to check (acceptance criteria prompts)");
    expect(md).toContain("## Gaps to resolve in review");
    expect(() => featureBrief(m, "student/student")).toThrow(/not a feature/);
  });
});

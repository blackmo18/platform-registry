import { cp, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, FunctionEntity, Model } from "@/core/model/types";
import { exportGroup, freeze } from "../../scripts/scaffold/export";
import { swapCallSnippet, swapSnippet } from "@/core/commands";
import { featureSpec } from "@/core/graph/views/feature";
import { functionSpec } from "@/core/graph/views/function";
import { SAMPLE, replaceIn } from "./helpers";

const REGISTER = "platforms/student/services/student/features/register/v2/feature.yaml";
const FN_FILE = "platforms/student/services/student/functions/get-additional-data.yaml";
const FN = "student/student/fn/get-additional-data";
const FEATURE = "student/student/register";
const GROUP = "get-additional-data";

let dir: string;
const load = async () => (await new ArchitectureLoader(dir).load()).model;
const group = (m: Model) => (m.entities[FEATURE] as Feature).groups.find((g) => g.id === GROUP)!;
const fn = (m: Model) => m.entities[FN] as FunctionEntity;
const problems = (m: Model, file: string) => m.diagnostics.filter((d) => d.file === file);

/** Export and freeze run on a copy of the sample without the exported function, so each test exports it afresh. */
describe("export a final group to a function", () => {
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "registry-export-"));
    await cp(SAMPLE, dir, { recursive: true });
    await unlink(path.join(dir, FN_FILE));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("creates a service function with the group's id and leaves the feature as it was", async () => {
    const before = await readFile(path.join(dir, REGISTER), "utf8");
    expect(group(await load()).swap).toBeUndefined();
    const changes = await exportGroup({ feature: FEATURE, group: GROUP, root: dir, today: "2026-12-18" });
    expect(changes).toEqual([{ path: FN_FILE, action: "created" }]);
    expect(await readFile(path.join(dir, REGISTER), "utf8")).toBe(before);

    const m = await load();
    expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(problems(m, FN_FILE)).toEqual([]);
    const f = fn(m);
    expect(f).toMatchObject({ id: GROUP, name: "getAdditionalData" });
    expect(f.visibility).toBeUndefined();
    expect(f.steps.map((s) => s.id)).toEqual(["resolve-school", "build-record"]);
    expect(f.signature.input).toEqual([{ name: "validRequest", type: "ValidRequest" }]);
    expect(f.signature.output).toEqual([{ name: "studentRecord", type: "StudentRecord" }]);
    expect(f.final).toMatchObject({ since: "2026-12-18", changed: false });
    // The step's link out of the group stays in the feature: it's where the feature goes next.
    expect(f.steps[1].next).toBeUndefined();
    expect(group(m).swap).toEqual({ fn: FN, same: true, differs: [] });
    // Comments are copied as written.
    expect(await readFile(path.join(dir, FN_FILE), "utf8")).toContain("# yaml-language-server: $schema=");
  });

  it("writes nothing on --dry-run", async () => {
    const changes = await exportGroup({ feature: FEATURE, group: GROUP, root: dir, dryRun: true });
    expect(changes).toEqual([{ path: FN_FILE, action: "created" }]);
    expect(existsSync(path.join(dir, FN_FILE))).toBe(false);
  });

  it("refuses a group that isn't final, an unknown group, a taken id, and a feature with errors", async () => {
    await expect(exportGroup({ feature: FEATURE, group: "input-validation", root: dir })).rejects.toThrow(/is not final. Add `final: true`/);
    await expect(exportGroup({ feature: FEATURE, group: "nope", root: dir })).rejects.toThrow(/has no group "nope". Its groups: input-validation, get-additional-data/);
    await exportGroup({ feature: FEATURE, group: GROUP, root: dir });
    await expect(exportGroup({ feature: FEATURE, group: GROUP, root: dir })).rejects.toThrow(/already has a function with the id get-additional-data/);
    await unlink(path.join(dir, FN_FILE));
    await replaceIn(dir, REGISTER, "- 1 row -> reject-duplicate", "- 1 row -> reject-duplicat");
    await expect(exportGroup({ feature: FEATURE, group: GROUP, root: dir })).rejects.toThrow(/has \d+ error\(s\). Fix them first/);
    expect(existsSync(path.join(dir, FN_FILE))).toBe(false);
  });

  it("refuses a parallel group: a function's process has no parallel yet", async () => {
    await replaceIn(dir, REGISTER, "    id: get-additional-data\n    final: true\n", "    id: get-additional-data\n    final: true\n    parallel: true\n");
    await expect(exportGroup({ feature: FEATURE, group: GROUP, root: dir })).rejects.toThrow(/is parallel, and a function's process has no parallel yet/);
    expect(existsSync(path.join(dir, FN_FILE))).toBe(false);
  });

  it("refuses a group with a response step: a function cannot reply to the feature's caller", async () => {
    await replaceIn(dir, REGISTER, "    id: persistence-and-response\n", "    id: persistence-and-response\n    final: true\n");
    await expect(exportGroup({ feature: FEATURE, group: "persistence-and-response", root: dir })).rejects.toThrow(/has a response step \(respond\)/);
    expect(existsSync(path.join(dir, "platforms/student/services/student/functions/persistence-and-response.yaml"))).toBe(false);
  });

  it("warns at the group when a final group no longer matches the function it was exported to", async () => {
    await exportGroup({ feature: FEATURE, group: GROUP, root: dir });
    expect(problems(await load(), REGISTER)).toEqual([]);
    await replaceIn(dir, REGISTER, "- Cache hit → use it", "- Cache hit → use it at once");
    const m = await load();
    const w = problems(m, REGISTER).find((d) => d.message.includes("no longer matches"))!;
    expect(w).toMatchObject({ severity: "warning", line: group(m).line });
    expect(w.message).toContain("steps differ");
    expect(w.hint).toContain(`npm run freeze -- ${FN}`);
    // The function itself did not change, so it is not reported.
    expect(problems(m, FN_FILE)).toEqual([]);
    // Not final, or the function unfrozen: two things may share a name on purpose.
    await replaceIn(dir, REGISTER, "    final: true\n    description: Looks up the school", "    description: Looks up the school");
    expect(problems(await load(), REGISTER).filter((d) => d.message.includes("no longer matches"))).toEqual([]);
  });

  it("doesn't hold a deprecated line to the function: it keeps saying what it served", async () => {
    const old = REGISTER.replace("/v2/", "/v1/");
    await exportGroup({ feature: FEATURE, group: GROUP, root: dir });
    await replaceIn(dir, old, "- Cache hit → use it", "- Cache hit → use it at once");
    const drift = async () => (await load()).diagnostics.filter((d) => d.message.includes("no longer matches")).map((d) => d.file);
    expect(await drift()).toEqual([]);
    await replaceIn(dir, old, "status: deprecated", "status: live");
    expect(await drift()).toEqual([old]);
  });

  it("drops the pill and says what differs when either side changes", async () => {
    await exportGroup({ feature: FEATURE, group: GROUP, root: dir });
    await replaceIn(dir, FN_FILE, "Cache hit → use it", "Cache hit → use it at once");
    let m = await load();
    expect(group(m).swap).toEqual({ fn: FN, same: false, differs: ["steps differ"] });
    // A changed final function: a warning at its final: block, with the freeze command.
    const w = problems(m, FN_FILE).find((d) => d.message.includes("was marked final"))!;
    expect(w).toMatchObject({ severity: "warning" });
    expect(w.hint).toContain(`npm run freeze -- ${FN}`);
    expect(fn(m).final?.changed).toBe(true);
    // Freeze accepts the change.
    expect(freeze({ function: FN, root: dir, today: "2026-12-19" })).toEqual([{ path: FN_FILE, action: "updated" }]);
    m = await load();
    expect(problems(m, FN_FILE)).toEqual([]);
    expect(fn(m).final).toMatchObject({ since: "2026-12-19", changed: false });

    await replaceIn(dir, REGISTER, "      StudentRecord: build-record", "      StudentRecord: build-record\n      School: resolve-school");
    expect(group(await load()).swap?.differs).toContain("out differs from its output");
  });

  it("offers the export command on a final group, and the replacement step once they match", async () => {
    let m = await load();
    expect(featureSpec(m, m.entities[FEATURE] as Feature).process.groups.find((g) => g.id === GROUP)!.data.info.command)
      .toMatchObject({ label: "Export to a function", text: `npm run export -- ${FEATURE} ${GROUP}` });
    await exportGroup({ feature: FEATURE, group: GROUP, root: dir });
    m = await load();
    const box = featureSpec(m, m.entities[FEATURE] as Feature).process.groups.find((g) => g.id === GROUP)!.data;
    expect(box).toMatchObject({ final: "final", swap: "getAdditionalData" });
    expect(box.info.command?.label).toBe("Replace with a call");
    // The group is called by a step, so switching is changing what that step calls.
    expect(box.info.command?.text).toBe("- to: fn/get-additional-data");
    // A group run inline is replaced by a step that carries its links out.
    expect(swapSnippet(group(m), FN)).toBe([
      "- id: get-additional-data", "  kind: processing", "  label: Get Additional Data", "  in: [ValidRequest]", "  out: [StudentRecord]",
      "  calls:", "    - to: fn/get-additional-data",
    ].join("\n"));
    expect(swapSnippet(group(m), FN, [{ to: "persistence-and-response", pass: ["StudentRecord"] }])).toBe([
      "- id: get-additional-data", "  kind: processing", "  label: Get Additional Data", "  in: [ValidRequest]", "  out: [StudentRecord]",
      "  calls:", "    - to: fn/get-additional-data", "  next:", "    - to: persistence-and-response", "      pass: [StudentRecord]",
    ].join("\n"));
  });
});

describe("functions with a process", () => {
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "registry-fnproc-"));
    await cp(SAMPLE, dir, { recursive: true });
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("is drawn like a feature, its signature on the left and its steps on the right", async () => {
    const m = await load();
    const spec = functionSpec(m, fn(m));
    expect(spec.root.data).toMatchObject({ variant: "function", label: "getAdditionalData", final: "final" });
    expect(spec.left[0].data.label).toBe("Signature");
    expect(spec.process.steps.map((s) => s.id)).toEqual(["process:resolve-school", "process:build-record"]);
  });

  it("checks its process: a return type no step puts out, and loops between functions", async () => {
    await replaceIn(dir, FN_FILE, "      type: StudentRecord\n", "      type: Receipt\n");
    let m = await load();
    expect(problems(m, FN_FILE).find((d) => d.message.includes("returns studentRecord: Receipt, but none of its steps puts out Receipt"))).toMatchObject({ severity: "warning" });

    await rm(dir, { recursive: true, force: true });
    await cp(SAMPLE, dir, { recursive: true });
    await replaceIn(dir, FN_FILE, "      - to: fn/build-student-record\n", "      - to: fn/get-additional-data\n");
    m = await load();
    expect(m.diagnostics.find((d) => d.message.startsWith("Functions call each other in a loop: get-additional-data → get-additional-data"))).toMatchObject({ severity: "error", file: FN_FILE });
  });

  it("only service functions may have a process", async () => {
    const lib = "libraries/shared/v2/functions/validate-uuid.yaml";
    await writeFile(path.join(dir, lib), (await readFile(path.join(dir, lib), "utf8")) + "processes:\n  - id: a\n    kind: validation\n    label: A\n");
    const m = await load();
    expect(problems(m, lib).find((d) => d.message.includes("Only service functions can have a process"))).toMatchObject({ severity: "error" });
  });

  it("after a swap, the feature still checks clean and its Side effects follow the call into the function", async () => {
    // The function also publishes, so the feature's Side effects should credit the step that calls it.
    await replaceIn(dir, FN_FILE, "      - to: fn/build-student-record\n", "      - to: student-events\n        effect: publish\n      - to: fn/build-student-record\n");
    let m = await load();
    const file = path.join(dir, REGISTER);
    const text = await readFile(file, "utf8");
    const from = text.indexOf("  # A group works like a function");
    const to = text.indexOf("  - group: Persistence and Response");
    const swapped = text.slice(0, from) + text.slice(to);
    await writeFile(file, swapped.replace("- to: get-additional-data # a group of this process: runs like a function, then this step goes on", swapCallSnippet(FN)));
    m = await load();
    expect(problems(m, REGISTER).filter((d) => d.severity === "error")).toEqual([]);
    const f = m.entities[FEATURE] as Feature;
    expect(f.steps.find((s) => s.id === "add-school-details")?.calls[0].to).toBe(FN);
    expect(f.emits.find((e) => e.to === "student/res/student-events")?.calls.map((c) => c.step)).toEqual(expect.arrayContaining(["add-school-details", "publish-event"]));
    expect(fn(m).usedBy).toEqual([{ from: FEATURE, step: "add-school-details" }]);
  });
});

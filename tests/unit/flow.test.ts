import { describe, expect, it } from "vitest";
import type { Feature, Model } from "@/core/model/types";
import { loadVariant, replaceIn } from "./helpers";

const REGISTER = "platforms/student/services/student/features/register.yaml";
const FILTER = "platforms/student/services/student/features/filter.yaml";
const ofFile = (m: Model, file: string) => m.diagnostics.filter((d) => d.file === file);
const find = (m: Model, text: string) => m.diagnostics.find((d) => `${d.message} ${d.hint ?? ""}`.includes(text));
const feature = (m: Model, address: string) => m.entities[address] as Feature;
const written = (m: Model, id: string) => feature(m, id).flow.filter((l) => !l.implicit).map(({ from, to, when, pass }) => ({ from, to, when, pass }));

/** Process chaining: ids, next:, checked in/out and emits. Each broken copy must be reported at its line. */
describe("process flow", () => {
  it("reads register's links: step → step, step → group, and end", async () => {
    const m = await loadVariant(async () => {});
    expect(ofFile(m, REGISTER)).toEqual([]);
    expect(written(m, "student/student/register")).toEqual([
      { from: "check-duplicate", to: "reject-duplicate", when: "idNumber already registered", pass: undefined },
      { from: "check-duplicate", to: "get-additional-data", when: undefined, pass: ["ValidRequest"] },
    ]);
    // Build record has no link of its own, so Persistence and Response follows Get Additional Data in order.
    expect(feature(m, "student/student/register").flow).toContainEqual({ from: "get-additional-data", to: "persistence-and-response", implicit: true });
    const f = feature(m, "student/student/register");
    expect(f.groups.map((g) => g.id)).toEqual(["input-validation", "get-additional-data", "persistence-and-response"]);
    expect(f.groups[1]).toMatchObject({ in: { names: ["ValidRequest"] }, out: { names: ["StudentRecord"] } });
    expect(f.groups[2].next).toBe("end");
    expect(f.steps.find((s) => s.id === "reject-duplicate")).toMatchObject({ next: "end", group: undefined });
    // Input validation's last step always leaves by its own links, so the group hands nothing on in order.
    expect(f.flow.filter((l) => l.to === "get-additional-data").map((l) => l.from)).toEqual(["check-duplicate"]);
  });

  it("without next:, runs in the order written, as before", async () => {
    const m = await loadVariant(async () => {});
    const f = feature(m, "student/student/filter");
    expect(f.flow.every((l) => l.implicit)).toBe(true);
    // Groups follow one another in list order; inside a group, each step is followed by the next one.
    const chain = (ids: string[]) => ids.slice(1).map((to, i) => ({ from: ids[i], to, implicit: true }));
    expect(f.flow).toEqual(expect.arrayContaining([...chain(f.groups.map((g) => g.id)), ...f.groups.flatMap((g) => chain(g.steps))]));
    expect(f.flow.length).toBe(f.groups.length - 1 + f.groups.reduce((n, g) => n + g.steps.length - 1, 0));
    expect(ofFile(m, FILTER)).toEqual([]);
  });

  it("gives a group a default id from its title", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "    id: get-additional-data\n", ""));
    expect(ofFile(m, REGISTER)).toEqual([]);
    expect(feature(m, "student/student/register").groups[1].id).toBe("get-additional-data");
  });

  it("names an unknown next: target, with its line and a suggestion", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "- to: reject-duplicate", "- to: reject-duplicat"));
    const d = find(m, `"reject-duplicat"`);
    expect(d).toMatchObject({ severity: "error", file: REGISTER });
    expect(d!.hint).toContain(`"reject-duplicate"`);
    expect(d!.line).toBeGreaterThan(20);
  });

  it("rejects a step and a group with the same id", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "  - id: reject-duplicate", "  - id: get-additional-data"));
    expect(find(m, `Id "get-additional-data" is used by more than one`)).toMatchObject({ severity: "error", file: REGISTER });
  });

  it("reports a step nothing goes to", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "          - to: reject-duplicate # step → step, only on this condition\n            when: idNumber already registered\n", ""));
    expect(find(m, `step "reject-duplicate" is never reached`)).toMatchObject({ severity: "error", file: REGISTER });
  });

  it("reports an in: that not every path hands on", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "in: [idNumber]", "in: [School]"));
    const d = find(m, `step "reject-duplicate" takes in School`);
    expect(d).toMatchObject({ severity: "error", file: REGISTER });
    expect(d!.hint).toContain("ValidRequest");
  });

  it("checks pass: against what the sender has and what the receiver takes in", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "pass: [ValidRequest]", "pass: [ValidRequest, Receipt]"));
    expect(find(m, `passes Receipt to "get-additional-data", but it doesn't have it`)).toMatchObject({ severity: "error" });
    expect(find(m, `passes Receipt to "get-additional-data", which doesn't take it in`)).toMatchObject({ severity: "error" });
  });

  it("reports a group out: that none of its steps puts out", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "out: [StudentRecord]", "out: [StudentRecord, Receipt]"));
    expect(find(m, `group "get-additional-data" hands on Receipt, but none of its steps`)).toMatchObject({ severity: "error" });
  });

  it("warns about an out: nothing after it takes in", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "out: [School]", "out: [School, Timetable]"));
    expect(find(m, `hands on Timetable, which nothing after it takes in`)).toMatchObject({ severity: "warning", file: REGISTER });
  });

  it("keeps emits: and the publish calls in step", async () => {
    const left = await loadVariant((d) => replaceIn(d, REGISTER, ", ev/registration-notice]", "]"));
    expect(find(left, "which its emits: leaves out")).toMatchObject({ severity: "warning", file: REGISTER });
    const extra = await loadVariant((d) => replaceIn(d, REGISTER, "    out: 409 Conflict\n", "    out: 409 Conflict\n    emits: [student-events]\n"));
    expect(find(extra, `step "reject-duplicate" says it emits`)).toMatchObject({ severity: "warning", file: REGISTER });
  });

  it("rejects a loop, naming it once at the link that goes back", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        out: 201 Created with the Student\n", "        out: 201 Created with the Student\n        next: [{ to: get-additional-data }]\n"));
    const loops = m.diagnostics.filter((d) => d.message.startsWith("The process loops"));
    expect(loops).toHaveLength(1);
    expect(loops[0]).toMatchObject({ severity: "error", file: REGISTER });
    expect(loops[0].message).toContain("get-additional-data → persistence-and-response → get-additional-data");
    expect(loops[0].line).toBeGreaterThan(40);
    const self = await loadVariant((d) => replaceIn(d, REGISTER, "    next: end\n", "    next: [{ to: reject-duplicate }]\n"));
    expect(find(self, "The process loops: reject-duplicate → reject-duplicate")).toMatchObject({ severity: "error" });
  });

  it("lets only steps link onward: a group may say next: end, nothing else", async () => {
    for (const to of ["persistence-and-response", "reject-duplicate"]) {
      const m = await loadVariant((d) => replaceIn(d, REGISTER, "    out: [StudentRecord]\n    steps:", `    out: [StudentRecord]\n    next: [{ to: ${to} }]\n    steps:`));
      const d = find(m, "a group can't link to a step or group");
      expect(d, to).toMatchObject({ severity: "error", file: REGISTER });
      expect(d!.message + (d!.hint ?? "")).toContain("put next: on the step inside it");
    }
  });

  it("lets ack: after name a group", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "processes:\n", "outcome:\n  ack: after get-additional-data\nprocesses:\n"));
    expect(ofFile(m, REGISTER).filter((d) => d.severity === "error")).toEqual([]);
    expect(feature(m, "student/student/register").outcome).toContainEqual(["Ack", "after the Get Additional Data group"]);
    const bad = await loadVariant((d) => replaceIn(d, REGISTER, "processes:\n", "outcome:\n  ack: after get-additional\nprocesses:\n"));
    expect(find(bad, `ack waits for step or group "get-additional"`)).toMatchObject({ severity: "error", file: REGISTER });
  });
});

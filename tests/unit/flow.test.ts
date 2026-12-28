import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Feature, Model } from "@/core/model/types";
import { loadVariant, replaceIn } from "./helpers";

const REGISTER = "platforms/student/services/student/features/register/v2/feature.yaml";
const FILTER = "platforms/student/services/student/features/filter/v1/feature.yaml";
const ofFile = (m: Model, file: string) => m.diagnostics.filter((d) => d.file === file);
const find = (m: Model, text: string) => m.diagnostics.find((d) => `${d.message} ${d.hint ?? ""}`.includes(text));
const feature = (m: Model, address: string) => m.entities[address] as Feature;
const written = (m: Model, id: string) => feature(m, id).flow.filter((l) => !l.implicit).map(({ from, to, when, otherwise, pass, call }) => ({ from, to, when, otherwise, pass, call }));

/** Process chaining: ids, next:, calls to groups, checked in/out. Each broken copy must be reported at its line. */
describe("process flow", () => {
  it("reads register's links: step → step, a step calling a group, and end", async () => {
    const m = await loadVariant(async () => {});
    expect(ofFile(m, REGISTER)).toEqual([]);
    expect(written(m, "student/student/register")).toEqual([
      { from: "add-school-details", to: "get-additional-data", when: undefined, otherwise: undefined, pass: undefined, call: 0 },
      { from: "check-duplicate", to: "reject-duplicate", when: "1 row", otherwise: undefined, pass: undefined, call: undefined },
      { from: "check-duplicate", to: "add-school-details", when: undefined, otherwise: true, pass: undefined, call: undefined },
    ]);
    const f = feature(m, "student/student/register");
    // check-duplicate says where it goes otherwise, so nothing falls through from its group in file order.
    expect(f.flow.filter((l) => l.implicit && l.from === "input-validation")).toEqual([]);
    expect(f.steps.find((s) => s.id === "check-duplicate")).toMatchObject({ on: "lookup" });
    expect(f.steps.find((s) => s.id === "check-duplicate")!.fallthrough).toBeUndefined();
    // Get Additional Data is called, so it is not in the order: Add school details is followed by Persistence and Response.
    expect(f.flow).toContainEqual({ from: "add-school-details", to: "persistence-and-response", implicit: true });
    expect(f.flow.filter((l) => l.implicit && (l.from === "get-additional-data" || l.to === "get-additional-data"))).toEqual([]);
    expect(f.groups.map((g) => g.id)).toEqual(["input-validation", "get-additional-data", "persistence-and-response"]);
    expect(f.groups[1]).toMatchObject({ in: { names: ["ValidRequest"] }, out: { names: ["StudentRecord"] } });
    // A reply ends the request, so neither the group that ends in Respond nor Reject needs next: end,
    // and nothing runs on from Respond into Reject.
    expect(f.groups[2].next).toBeUndefined();
    expect(f.flow.filter((l) => l.from === "persistence-and-response" || l.from === "respond")).toEqual([]);
    expect(f.steps.find((s) => s.id === "add-school-details")!.calls[0]).toMatchObject({ group: "get-additional-data", to: null });
    expect(f.steps.find((s) => s.id === "reject-duplicate")).toMatchObject({ next: undefined, group: undefined });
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
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "- 1 row -> reject-duplicate", "- 1 row -> reject-duplicat"));
    const d = find(m, `"reject-duplicat"`);
    expect(d).toMatchObject({ severity: "error", file: REGISTER });
    expect(d!.hint).toContain(`"reject-duplicate"`);
    expect(d!.line).toBeGreaterThan(20);
  });

  it("rejects a step and a group with the same id", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "  - id: reject-duplicate", "  - id: get-additional-data"));
    expect(find(m, `Id "get-additional-data" is used by more than one`)).toMatchObject({ severity: "error", file: REGISTER });
  });

  it("lets a branch lead to a step of a group, and still reports a step it skips", async () => {
    const FIND = "platforms/student/services/student/features/find/v1/feature.yaml";
    const jumpTo = (to: string) => loadVariant(async (d) => {
      const [before, rest] = readFileSync(path.join(d, FIND), "utf8").split("  - id: query-students\n");
      const [inside, after] = rest.split("  - id: respond\n");
      const branch = `    next:\n      when:\n        - nothing to look up -> respond\n        - else -> ${to}\n`;
      const steps = `  - id: query-students\n${inside}`.replace(/^(?=.)/gm, "    ");
      writeFileSync(path.join(d, FIND), `${before}${branch}  - group: Read\n    id: read\n    steps:\n${steps}  - id: respond\n${after}`);
    });
    expect(find(await jumpTo("query-students"), "is never reached")).toBeUndefined();
    const skipped = await jumpTo("shape-response");
    expect(find(skipped, `step "query-students" is never reached`)).toMatchObject({ severity: "error" });
    expect(find(skipped, `group "read" is never reached`)).toBeUndefined();
  });

  it("reports a step nothing goes to", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "            - 1 row -> reject-duplicate\n", ""));
    expect(find(m, `step "reject-duplicate" is never reached`)).toMatchObject({ severity: "error", file: REGISTER });
  });

  it("reports an in: that not every path hands on", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "in: [idNumber]", "in: [School]"));
    const d = find(m, `step "reject-duplicate" takes in School`);
    expect(d).toMatchObject({ severity: "error", file: REGISTER });
    expect(d!.hint).toContain("ValidRequest");
  });

  it("checks pass: against what the sender has and what the receiver takes in", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "            - 1 row -> reject-duplicate\n", "            - 1 row -> reject-duplicate: { pass: [idNumber, Receipt] }\n"));
    expect(find(m, `passes Receipt to "reject-duplicate", but it doesn't have it`)).toMatchObject({ severity: "error" });
    expect(find(m, `passes Receipt to "reject-duplicate", which doesn't take it in`)).toMatchObject({ severity: "error" });
  });

  describe("a group's out names the step each result comes from", () => {
    const OUT = "    out:\n      StudentRecord: build-record # returned to the step that calls the group, from this step\n";
    const withOut = (out: string) => (d: string) => replaceIn(d, REGISTER, OUT, `    out:\n${out}\n`);
    const audit = (out: string) => `      - id: audit\n        kind: processing\n        label: Audit\n        does: Notes the lookup.\n        in: [School]\n        out: [${out}]\n  - group: Persistence and Response`;

    it("rejects the old list form with a hint to write a map", async () => {
      const m = await loadVariant((d) => replaceIn(d, REGISTER, OUT, "    out: [StudentRecord]\n"));
      expect(find(m, "write it as a map, out: { StudentRecord: <step id> }")).toMatchObject({ severity: "error", file: REGISTER });
    });

    it("rejects a step that is not in the group, with a did you mean", async () => {
      const d = find(await loadVariant(withOut("      StudentRecord: build-recrd")), `returns StudentRecord from "build-recrd", which is no step of this group`);
      expect(d).toMatchObject({ severity: "error" });
      expect(d!.hint).toContain(`Did you mean "build-record"?`);
    });

    it("rejects a step that does not put the result out", async () => {
      expect(find(await loadVariant(withOut("      StudentRecord: resolve-school")), `from step "resolve-school", which does not put it out`)).toMatchObject({ severity: "error" });
    });

    it("rejects a step that a path through the group skips", async () => {
      const m = await loadVariant(async (d) => {
        await replaceIn(d, REGISTER, "        out: [School]\n", "        out: [School]\n        next:\n          when:\n            - school is closed -> audit\n");
        await replaceIn(d, REGISTER, "  - group: Persistence and Response", audit("Note"));
      });
      expect(find(m, `from step "build-record", but a path through the group skips that step`)).toMatchObject({ severity: "error" });
    });

    it("lets the group choose when two steps put out the same name", async () => {
      const m = await loadVariant(async (d) => {
        await replaceIn(d, REGISTER, "  - group: Persistence and Response", audit("StudentRecord"));
        await withOut("      StudentRecord: audit")(d);
      });
      expect(m.diagnostics.filter((x) => x.file === REGISTER && x.severity === "error")).toEqual([]);
      expect((m.entities["student/student/register"] as Feature).groups.find((g) => g.id === "get-additional-data")!.sources).toEqual({ StudentRecord: "audit" });
    });

    it("passes one of its own in through with `in`, and only one it takes", async () => {
      expect((await loadVariant(withOut("      StudentRecord: build-record\n      ValidRequest: in"))).diagnostics.filter((x) => x.file === REGISTER && x.severity === "error")).toEqual([]);
      expect(find(await loadVariant(withOut("      StudentRecord: build-record\n      School: in")), `returns School from its in, but its in does not take School`)).toMatchObject({ severity: "error" });
    });
  });

  it("warns about an out: nothing after it takes in", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "out: [School]", "out: [School, Timetable]"));
    expect(find(m, `hands on Timetable, which nothing after it takes in`)).toMatchObject({ severity: "warning", file: REGISTER });
  });

  it("has no emits: key: what a step publishes comes from its calls", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "    out: 409 Conflict\n", "    out: 409 Conflict\n    emits: [student-events]\n"));
    expect(ofFile(m, REGISTER).some((d) => d.severity === "error" && d.message.includes("emits"))).toBe(true);
  });

  it("hands a group's out back to the step that calls it, unless the call is async", async () => {
    // Without the return the step could not put out StudentRecord, and Persistence and Response would not get it.
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        gets: StudentRecord\n", "        async: true\n"));
    expect(find(m, `starts group "get-additional-data" with async: true, so nothing comes back, but the group hands on StudentRecord`)).toMatchObject({ severity: "warning", file: REGISTER });
  });

  it("checks what a called group takes in against what the calling step has", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "    description: Looks up the school and builds the record.\n    in: [ValidRequest]\n", "    description: Looks up the school and builds the record.\n    in: [ValidRequest, Timetable]\n"));
    expect(find(m, `group "get-additional-data" takes in Timetable`)).toMatchObject({ severity: "error", file: REGISTER });
  });

  it("rejects a next: that names a group: it is called, not linked to", async () => {
    const bad = await loadVariant((d) => replaceIn(d, REGISTER, "    out: [StudentRecord]\n    calls:", "    out: [StudentRecord]\n    next: [{ to: persistence-and-response }]\n    calls:"));
    const d = find(bad, "a group is called, not linked to");
    expect(d).toMatchObject({ severity: "error", file: REGISTER });
    expect(d!.hint).toContain("calls");
  });

  it("does not let a called group link out of itself", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        out: [StudentRecord]\n        map:", "        out: [StudentRecord]\n        next: [{ to: reject-duplicate }]\n        map:"));
    expect(find(m, `is in group "get-additional-data", which is called like a function`)).toMatchObject({ severity: "error", file: REGISTER });
  });

  it("rejects a group that calls itself, naming the loop at the call", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "            gets: registeredDay\n", "            gets: registeredDay\n          - to: get-additional-data\n"));
    expect(m.diagnostics.find((x) => x.message.startsWith("The process loops"))).toMatchObject({ severity: "error", file: REGISTER });
  });

  it("rejects a loop, naming it once at the link that goes back", async () => {
    const m = await loadVariant((d) => replaceIn(d, REGISTER, "        out: 201 Created with the Student\n", "        out: 201 Created with the Student\n        next: [{ to: add-school-details }]\n"));
    const loops = m.diagnostics.filter((d) => d.message.startsWith("The process loops"));
    expect(loops).toHaveLength(1);
    expect(loops[0]).toMatchObject({ severity: "error", file: REGISTER });
    expect(loops[0].message).toContain("add-school-details → persistence-and-response → add-school-details");
    expect(loops[0].line).toBeGreaterThan(40);
    const self = await loadVariant((d) => replaceIn(d, REGISTER, "    out: 409 Conflict\n", "    out: 409 Conflict\n    next: [{ to: reject-duplicate }]\n"));
    expect(find(self, "The process loops: reject-duplicate → reject-duplicate")).toMatchObject({ severity: "error" });
  });

  it("lets only steps link onward: a group may say next: end, nothing else", async () => {
    for (const to of ["persistence-and-response", "reject-duplicate"]) {
      const m = await loadVariant((d) => replaceIn(d, REGISTER, "    id: get-additional-data\n", `    id: get-additional-data\n    next: [{ to: ${to} }]\n`));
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
  describe("next: when, a branch", () => {
    const ARMS = "            - 1 row -> reject-duplicate\n            - else -> add-school-details\n";
    const withArms = (arms: string) => (d: string) => replaceIn(d, REGISTER, ARMS, arms);

    it("reads then and -> the same, and warns on then so npm run tidy can make files uniform", async () => {
      const m = await loadVariant(withArms("            - 1 row then reject-duplicate\n            - else then add-school-details\n"));
      expect(written(m, "student/student/register").filter((l) => l.from === "check-duplicate").map((l) => [l.to, l.when ?? "else"])).toEqual([["reject-duplicate", "1 row"], ["add-school-details", "else"]]);
      const then = ofFile(m, REGISTER).filter((d) => d.message.includes("written with then"));
      expect(then).toHaveLength(2);
      expect(then[0]).toMatchObject({ severity: "warning" });
      expect(then[0].hint).toContain("npm run tidy");
    });

    it("keeps a quoted arm whose condition has a colon", async () => {
      const m = await loadVariant(withArms(`            - "status: taken -> reject-duplicate"\n            - else -> add-school-details\n`));
      expect(ofFile(m, REGISTER)).toEqual([]);
      expect(written(m, "student/student/register")).toContainEqual(expect.objectContaining({ to: "reject-duplicate", when: "status: taken" }));
    });

    it("refuses an arm that doesn't end in -> <step>", async () => {
      const m = await loadVariant(withArms("            - 1 row reject-duplicate\n            - else -> add-school-details\n"));
      expect(ofFile(m, REGISTER).find((d) => d.severity === "error")?.message + "").toMatch(/->/);
    });

    it("refuses an else that isn't last, and two else arms", async () => {
      const early = await loadVariant(withArms("            - else -> add-school-details\n            - 1 row -> reject-duplicate\n"));
      expect(find(early, "is not the last, so the arms after it are never tried")).toMatchObject({ severity: "error", file: REGISTER });
      const two = await loadVariant(withArms("            - else -> reject-duplicate\n            - else -> add-school-details\n"));
      expect(find(two, "has 2 else arms")).toMatchObject({ severity: "error", file: REGISTER });
    });

    it("takes else as optional: without it, no warning, and it goes on to the next item", async () => {
      const m = await loadVariant(withArms("            - 1 row -> reject-duplicate\n"));
      expect(ofFile(m, REGISTER)).toEqual([]);
      const f = feature(m, "student/student/register");
      expect(f.steps.find((s) => s.id === "check-duplicate")!.fallthrough).toBe("add-school-details");
      expect(f.flow).toContainEqual({ from: "input-validation", to: "add-school-details", implicit: true });
    });

    it("refuses an on: that is not one of the step's calls, with a did you mean", async () => {
      const m = await loadVariant((d) => replaceIn(d, REGISTER, "on: lookup", "on: lookp"));
      const d = find(m, `branches on "lookp", which is not one of its calls`);
      expect(d).toMatchObject({ severity: "error", file: REGISTER });
      expect(d!.hint).toContain(`Did you mean "lookup"?`);
    });

    it("refuses when: on a jump list, and warns on a list that jumps to two steps at once", async () => {
      const m = await loadVariant((d) => replaceIn(d, REGISTER, "          on: lookup # the call whose answer decides; arms are tried top to bottom\n          when:\n" + ARMS, "          - to: reject-duplicate\n            when: 1 row\n          - to: add-school-details\n"));
      expect(find(m, "writes a condition on a link")).toMatchObject({ severity: "error", file: REGISTER });
      const fan = await loadVariant((d) => replaceIn(d, REGISTER, "          on: lookup # the call whose answer decides; arms are tried top to bottom\n          when:\n" + ARMS, "          - to: reject-duplicate\n          - to: add-school-details\n"));
      expect(find(fan, "jumps to 2 steps at once")).toMatchObject({ severity: "warning", file: REGISTER });
    });

    it("refuses a call to a group that replies: a call comes back, a reply ends the request", async () => {
      const m = await loadVariant((d) => replaceIn(d, REGISTER, "        out: [School]\n", "        out: [School]\n      - id: early-reply\n        kind: response\n        label: Early reply\n        does: Replies.\n        in: [School]\n        out: 200 OK\n"));
      expect(find(m, `whose step "early-reply" replies to the client`)).toMatchObject({ severity: "error", file: REGISTER });
    });
  });
});

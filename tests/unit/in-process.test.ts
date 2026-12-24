import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { featureBrief } from "@/core/context";
import { nodeId } from "@/core/graph/ids";
import { featureSpec } from "@/core/graph/views/feature";
import { platformGraph } from "@/core/graph/views/platform";
import { serviceGraph } from "@/core/graph/views/service";
import type { Feature, FunctionEntity, Model, Platform, Service } from "@/core/model/types";
import { loadVariant, replaceIn } from "./helpers";

const SVC = "platforms/student/services/student";
const FIND = `${SVC}/features/find/v1/feature.yaml`;
const LEDGER = "platforms/fees/services/ledger/features/list-balances/v1/feature.yaml";
const find = (m: Model, text: string) => m.diagnostics.find((d) => `${d.message} ${d.hint ?? ""}`.includes(text));
const feature = (m: Model, a: string) => m.entities[a] as Feature;

/** Adds a function to a service: with a process of one step making these calls, or signature only. */
async function addFn(dir: string, svc: string, id: string, calls: string[]) {
  await mkdir(path.join(dir, svc, "functions"), { recursive: true });
  await writeFile(path.join(dir, svc, "functions", `${id}.yaml`), `apiVersion: registry/v1
kind: function
id: ${id}
version: 1.0.0
name: ${id}
type: function
description: Test.
signature:
  input: [{ name: query, type: Query }]
  output: [{ name: rows, type: Rows }]
${calls.length ? `processes:
  - id: run
    kind: processing
    label: Run
    in: [Query]
    out: [Rows]
    calls:
${calls.map((c) => `      - { ${c} }\n`).join("")}` : ""}`);
}
/** Feature find's query step calls this instead of the database. */
const findCalls = (d: string, call: string) => replaceIn(d, FIND, "      - to: student-db\n        sends: SELECT WHERE id = :id | full_name ILIKE :lastName%\n        gets: Rows", `      - { ${call} }`);
const ledgerCalls = (d: string, call: string) => replaceIn(d, LEDGER, "    calls:\n", `    calls:\n      - { ${call} }\n`);

describe("calls inside a service are in-process", () => {
  it("runs entry → function b → function a → dependencies", async () => {
    const m = await loadVariant(async (d) => {
      await addFn(d, SVC, "a", ["to: student-db, sends: INSERT x"]);
      await addFn(d, SVC, "b", ["to: fn/a"]);
      await findCalls(d, "to: fn/b");
    });
    expect(m.diagnostics).toEqual([]);
    expect(feature(m, "student/student/find").emits.map((e) => `${e.effect} ${e.to}`)).toEqual(["create student/res/student-db"]);
  });

  it("runs entry → function b → feature a: no effect: needed, and Side effects follow its steps", async () => {
    const m = await loadVariant(async (d) => {
      await addFn(d, SVC, "b", ["to: student/student/register"]);
      await findCalls(d, "to: fn/b");
    });
    expect(m.diagnostics).toEqual([]);
    const register = feature(m, "student/student/register");
    const key = (f: Feature) => f.emits.map((e) => `${e.effect} ${e.to}`).sort();
    expect(register.emits.length).toBeGreaterThan(0);
    expect(key(feature(m, "student/student/find"))).toEqual(key(register));
    expect((m.entities["student/student/fn/b"] as FunctionEntity).emits.length).toBeGreaterThan(0);
    expect(featureBrief(m, "student/student/register").callers.some((c) => c.includes("student/student/fn/b"))).toBe(true);
    // The service does not depend on itself.
    expect((m.entities["student/student"] as Service).uses.map((u) => u.to)).not.toContain("student/student/register");
  });

  it("draws a feature calling a sibling feature as code it runs, not as something remote", async () => {
    const m = await loadVariant((d) => findCalls(d, "to: student/student/register"));
    expect(m.diagnostics).toEqual([]);
    const card = featureSpec(m, feature(m, "student/student/find")).process.targets.find((t) => t.id === nodeId.uses("student/student/register"))!;
    expect(card.tier).toBe(1);
    expect(card.data.info!.table!.rows[0][0], "never the URL: it is not called over the network").toBe("function not named");
    expect(featureBrief(m, "student/student/find").gaps.filter((g) => g.kind === "unhandled-failure")).toEqual([]);
  });

  it("warns about effect: on it, and about calling the own service by its address", async () => {
    const a = await loadVariant((d) => findCalls(d, "to: student/student/register, effect: create"));
    expect(find(a, "which an in-process call doesn't use")).toMatchObject({ severity: "warning", file: FIND });
    const b = await loadVariant((d) => findCalls(d, "to: student/student"));
    expect(b.diagnostics.map((x) => x.message)).toEqual([expect.stringContaining("calls its own service")]);
  });

  it("rejects a loop through features and functions", async () => {
    const m = await loadVariant(async (d) => {
      await addFn(d, SVC, "b", ["to: student/student/find"]);
      await findCalls(d, "to: fn/b");
    });
    expect(find(m, "Features and functions call each other in a loop")).toMatchObject({ severity: "error" });
  });
});

describe("a function counts for the service's dependencies", () => {
  it("asks for what a function calls under uses, and shows it on the service page", async () => {
    const m = await loadVariant((d) => addFn(d, SVC, "a", ["to: fees/ledger/list-balances, effect: read"]));
    expect(find(m, "does not list fees/ledger under uses")).toMatchObject({ severity: "warning", file: `${SVC}/functions/a.yaml` });
    expect((m.entities["student/student"] as Service).uses.map((u) => u.to)).toContain("fees/ledger/list-balances");
  });

  it("rejects a call to another service's function, from a step or under uses", async () => {
    const called = await loadVariant(async (d) => {
      await addFn(d, SVC, "a", ["to: student-db, sends: INSERT x"]);
      await ledgerCalls(d, "to: student/student/fn/a");
    });
    expect(find(called, "is a function of student/student, so fees/ledger can't call it")).toMatchObject({ severity: "error", file: LEDGER, hint: expect.stringMatching(/endpoint.*library/) });
    const used = await loadVariant(async (d) => {
      await addFn(d, SVC, "a", ["to: student-db, sends: INSERT x"]);
      await replaceIn(d, "platforms/fees/services/ledger/service.yaml", "uses:\n", "uses:\n  - { to: student/student/fn/a, how: insert }\n");
    });
    expect(find(used, "is a function of student/student")).toMatchObject({ severity: "error", file: "platforms/fees/services/ledger/service.yaml" });
  });

  it("draws a feature of another platform calling in as a caller", async () => {
    const m = await loadVariant((d) => ledgerCalls(d, "to: student/student/find, effect: read"));
    expect(find(m, "does not list student/student under uses")).toMatchObject({ severity: "warning", file: LEDGER });
    // The platform page draws a caller from another platform as a dependency box.
    const into = (g: { edges: { source: string; target: string }[] }) => g.edges.some((e) => [nodeId.service("fees/ledger"), nodeId.dep("fees/ledger")].includes(e.source) && e.target === nodeId.service("student/student"));
    expect(into(serviceGraph(m, m.entities["student/student"] as Service))).toBe(true);
    expect(into(platformGraph(m, m.entities.student as Platform))).toBe(true);
  });

  it("finds a cycle of services through what a function calls", async () => {
    const m = await loadVariant(async (d) => {
      await addFn(d, SVC, "a", ["to: fees/ledger/list-balances, effect: read"]);
      await ledgerCalls(d, "to: student/student/find, effect: read");
    });
    expect(m.diagnostics.some((x) => /in a cycle: .*fees\/ledger/.test(x.message))).toBe(true);
  });
});

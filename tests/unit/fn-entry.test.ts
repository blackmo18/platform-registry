import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { featureBrief } from "@/core/context";
import { nodeId } from "@/core/graph/ids";
import { featureSpec } from "@/core/graph/views/feature";
import { layoutFeatureTree } from "@/core/layout/tree";
import type { Feature, Model, Service } from "@/core/model/types";
import { loadVariant, replaceIn } from "./helpers";

const SVC = "platforms/student/services/student";
const FIND = `${SVC}/features/find/v1/feature.yaml`;
const LEDGER = "platforms/fees/services/ledger/features/list-balances/v1/feature.yaml";
const ADDRESS = "student/student/lookup";
const feature = (m: Model, a = ADDRESS) => m.entities[a] as Feature;

/** Adds `lookup`, a feature with no endpoint that reads and writes the database, and lists it in the service. */
async function addLookup(dir: string, { extra = "", line = 1, listed = true, visibility = "private" } = {}) {
  const at = path.join(dir, SVC, `features/lookup/v${line}`);
  await mkdir(at, { recursive: true });
  await writeFile(path.join(at, "feature.yaml"), `apiVersion: registry/v1
kind: feature
id: lookup
version: ${line}.0.0
status: live
name: Look up students
${extra}summary: Finds students for the features that have an endpoint.
entry:
  fn:
    name: lookupStudents
    visibility: ${visibility}
    input: [{ name: query, type: Query }]
    output: [{ name: rows, type: Rows }]
    throws: [NOT_FOUND]
processes:
  - id: read
    kind: persistence
    label: Read rows
    in: [Query]
    out: [Rows]
    calls:
      - { to: student-db, sends: INSERT lookups, gets: Rows }
`);
  if (listed) await replaceIn(dir, `${SVC}/service.yaml`, "features:\n", "features:\n  lookup: v1\n");
}
const findCalls = (d: string, call: string) => replaceIn(d, FIND, "      - to: student-db\n        sends: SELECT WHERE id = :id | full_name ILIKE :lastName%\n        gets: Rows", `      - { ${call} }`);

describe("entry: fn alone, a feature with no endpoint", () => {
  it("is run by a feature that has one, and its side effects show there", async () => {
    const m = await loadVariant(async (d) => {
      await addLookup(d);
      await findCalls(d, `to: ${ADDRESS}, sends: Query, gets: Rows`);
    });
    expect(m.diagnostics).toEqual([]);
    expect(feature(m, "student/student/find").emits.map((e) => `${e.effect} ${e.to}`)).toEqual(["create student/res/student-db"]);
    expect(feature(m).entry).toMatchObject({ badge: "Function", label: "lookupStudents(query)", inProcess: true, errors: [["NOT_FOUND", ""]] });
    expect(feature(m).entry.line).toBeUndefined();
    expect(Object.fromEntries(feature(m).entry.fn!.rows)["Called by"]).toBe(feature(m, "student/student/find").name);
  });

  it("draws its parameters, returns and errors, and has a brief", async () => {
    const m = await loadVariant((d) => addLookup(d));
    const ids = featureSpec(m, feature(m)).left.flatMap((b) => b.kids.flatMap((k) => [k.id, ...(k.kids ?? []).map((x) => x.id)]));
    expect(ids).toEqual(expect.arrayContaining([nodeId.apiEndpoint, nodeId.inputFields, nodeId.outputFields, nodeId.apiErrors]));
    expect(ids).not.toContain(nodeId.apiOutcome);
    expect(featureBrief(m, ADDRESS).entry).toMatchObject({ badge: "Function", input: ["query: Query"], output: ["rows: Rows"] });
  });

  it("can't be called, or listed under uses, by another service", async () => {
    const called = await loadVariant(async (d) => {
      await addLookup(d);
      await replaceIn(d, LEDGER, "    calls:\n", `    calls:\n      - { to: ${ADDRESS}, effect: read }\n`);
    });
    expect(called.diagnostics.filter((x) => x.severity === "error")).toEqual([expect.objectContaining({ file: LEDGER, message: expect.stringContaining("has no endpoint") })]);
    const used = await loadVariant(async (d) => {
      await addLookup(d);
      await replaceIn(d, "platforms/fees/services/ledger/service.yaml", "uses:\n", `uses:\n  - { to: ${ADDRESS}, how: find }\n`);
    });
    expect(used.diagnostics.filter((x) => x.severity === "error")).toEqual([expect.objectContaining({ message: expect.stringContaining("has no endpoint") })]);
  });

  it("belongs to no contract line, and may have two live versions", async () => {
    const two = await loadVariant(async (d) => {
      await addLookup(d);
      await addLookup(d, { line: 2, listed: false });
    });
    expect(two.diagnostics.filter((x) => x.severity === "error")).toEqual([]);
    const named = await loadVariant((d) => addLookup(d, { extra: "contract: v1\n" }));
    expect(named.diagnostics).toEqual([expect.objectContaining({ severity: "warning", message: expect.stringContaining("no contract line") })]);
  });
});

describe("entry: fn next to an endpoint", () => {
  const withFn = (d: string, fn: string) => replaceIn(d, FIND, "entry:\n", `entry:\n  fn: { ${fn} }\n`);
  const FIND_AT = "student/student/find";
  const ledgerCalls = (d: string, more = "") => replaceIn(d, LEDGER, "    calls:\n", `    calls:\n      - { to: ${FIND_AT}${more} }\n`);
  const about = (m: Model, text: string) => m.diagnostics.filter((x) => x.message.includes(text));

  it("is optional, and keeps the endpoint and its contract", async () => {
    const [without, m] = [await loadVariant(async () => {}), await loadVariant((d) => withFn(d, "name: findStudent, visibility: private"))];
    expect(m.diagnostics).toEqual([]);
    expect(feature(without, FIND_AT).entry.fn).toBeUndefined();
    const { fn, ...entry } = feature(m, FIND_AT).entry;
    expect(fn).toMatchObject({ name: "findStudent", visibility: "private" });
    expect({ ...entry, source: null }).toEqual({ ...feature(without, FIND_AT).entry, source: null });
  });

  it("draws endpoint, function, feature in a row, with nothing overlapping", async () => {
    const m = await loadVariant((d) => withFn(d, "name: findStudent, visibility: private"));
    const g = layoutFeatureTree(featureSpec(m, feature(m, FIND_AT)), new Set());
    const x = (id: string) => g.nodes.find((n) => n.id === id)!.position.x;
    expect(x(nodeId.inputFields)).toBeLessThan(x(nodeId.apiEndpoint));
    expect(x(nodeId.apiEndpoint)).toBeLessThan(x(nodeId.apiFn));
    expect(x(nodeId.apiFn)).toBeLessThan(x(nodeId.api));
    const links = g.edges.map((e) => [e.source, e.target].sort().join(" "));
    for (const pair of [[nodeId.api, nodeId.apiFn], [nodeId.apiFn, nodeId.apiEndpoint], [nodeId.apiEndpoint, nodeId.inputFields]]) expect(links).toContain([...pair].sort().join(" "));
  });

  it("private: another service still calls the endpoint, and says what it does there", async () => {
    const m = await loadVariant(async (d) => {
      await withFn(d, "name: findStudent, visibility: private");
      await ledgerCalls(d);
    });
    expect(m.diagnostics.filter((x) => x.severity === "error")).toEqual([]);
    expect(about(m, "without saying what it does there")).toHaveLength(1);
  });

  it("public: another service runs it directly, and depends on its service", async () => {
    const m = await loadVariant(async (d) => {
      await withFn(d, "name: findStudent, visibility: public");
      await ledgerCalls(d);
    });
    expect(about(m, "without saying what it does there")).toEqual([]);
    expect(about(m, "does not list student/student under uses")).toHaveLength(1);
    expect((m.entities["fees/ledger"] as Service).uses.map((u) => u.to)).toContain(FIND_AT);
    const effect = await loadVariant(async (d) => {
      await withFn(d, "name: findStudent, visibility: public");
      await ledgerCalls(d, ", effect: read");
    });
    expect(about(effect, "directly with effect: read")).toHaveLength(1);
  });

  it("internal: open to its platform only", async () => {
    const m = await loadVariant(async (d) => {
      await addLookup(d, { visibility: "internal" });
      await replaceIn(d, LEDGER, "    calls:\n", `    calls:\n      - { to: ${ADDRESS} }\n`);
    });
    expect(m.diagnostics.filter((x) => x.severity === "error")).toEqual([expect.objectContaining({ message: expect.stringContaining("internal to platform student"), hint: expect.stringContaining("public") })]);
  });

  it("refuses input next to an endpoint, a missing one without it, and an empty entry", async () => {
    const extra = await loadVariant((d) => withFn(d, "name: findStudent, visibility: private, input: []"));
    expect(about(extra, "is not written next to `http`")).toHaveLength(1);
    const entry = (d: string, text: string) => replaceIn(d, FIND, "entry:\n  http: findStudent\n", `${text}\n`);
    expect(about(await loadVariant((d) => entry(d, "entry: { fn: { name: x, visibility: private } }")), "needs `input`")).not.toHaveLength(0);
    expect(about(await loadVariant((d) => entry(d, "entry: {}")), "exactly one of `http`")).toHaveLength(1);
  });
});

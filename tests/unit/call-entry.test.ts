import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { featureBrief } from "@/core/context";
import { nodeId } from "@/core/graph/ids";
import { featureSpec } from "@/core/graph/views/feature";
import type { Feature, Model } from "@/core/model/types";
import { loadVariant, replaceIn } from "./helpers";

const SVC = "platforms/student/services/student";
const FIND = `${SVC}/features/find/v1/feature.yaml`;
const LEDGER = "platforms/fees/services/ledger/features/list-balances/v1/feature.yaml";
const ADDRESS = "student/student/lookup";
const feature = (m: Model, a = ADDRESS) => m.entities[a] as Feature;

/** Adds `lookup`, a feature with no endpoint that reads and writes the database, and lists it in the service. */
async function addLookup(dir: string, { extra = "", line = 1, listed = true } = {}) {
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
  call:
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

describe("entry: call, a feature with no endpoint", () => {
  it("is run by a feature that has one, and its side effects show there", async () => {
    const m = await loadVariant(async (d) => {
      await addLookup(d);
      await findCalls(d, `to: ${ADDRESS}, sends: Query, gets: Rows`);
    });
    expect(m.diagnostics).toEqual([]);
    expect(feature(m, "student/student/find").emits.map((e) => `${e.effect} ${e.to}`)).toEqual(["create student/res/student-db"]);
    expect(feature(m).entry).toMatchObject({ badge: "In-process", label: "lookup(query)", inProcess: true, errors: [["NOT_FOUND", ""]] });
    expect(feature(m).entry.line).toBeUndefined();
    expect(Object.fromEntries(feature(m).entry.rows)["Called by"]).toBe(feature(m, "student/student/find").name);
  });

  it("draws its parameters, returns and errors, and has a brief", async () => {
    const m = await loadVariant((d) => addLookup(d));
    const ids = featureSpec(m, feature(m)).left.flatMap((b) => b.kids.flatMap((k) => [k.id, ...(k.kids ?? []).map((x) => x.id)]));
    expect(ids).toEqual(expect.arrayContaining([nodeId.apiEndpoint, nodeId.inputFields, nodeId.outputFields, nodeId.apiErrors]));
    expect(ids).not.toContain(nodeId.apiOutcome);
    expect(featureBrief(m, ADDRESS).entry).toMatchObject({ badge: "In-process", input: ["query: Query"], output: ["rows: Rows"] });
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

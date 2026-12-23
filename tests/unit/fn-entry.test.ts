import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { featureBrief } from "@/core/context";
import { nodeId } from "@/core/graph/ids";
import { featureSpec } from "@/core/graph/views/feature";
import type { Graph } from "@/core/graph/types";
import { heightOf, layoutFeatureTree, SIZE } from "@/core/layout/tree";
import { pageView } from "@/core/page";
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

const tree = (m: Model, a: string, closed: string[] = []) => {
  const g = layoutFeatureTree(featureSpec(m, feature(m, a)), new Set(closed));
  return { g, from: (id: string) => g.edges.filter((e) => e.source === id).map((e) => e.target), x: (id: string) => g.nodes.find((n) => n.id === id)!.position.x };
};
/** Pairs of top-level boxes covering each other. */
const overlaps = (g: Graph) => {
  const all = g.nodes.filter((n) => !n.parentId).map((n) => ({ id: n.id, ...n.position, w: n.width ?? (n.data.branch ? 170 : n.data.big ? 300 : SIZE.box), h: n.height ?? heightOf(n.data) }));
  return all.flatMap((a, i) => all.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => `${a.id} ${b.id}`));
};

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

  it("draws function, feature: no Entry, and its parameters, returns, errors and callers on the function", async () => {
    const m = await loadVariant(async (d) => {
      await addLookup(d);
      await findCalls(d, `to: ${ADDRESS}, sends: Query, gets: Rows`);
    });
    const { g, from } = tree(m, ADDRESS);
    expect(g.nodes.map((n) => n.id)).not.toContain(nodeId.api);
    expect(g.nodes.map((n) => n.id)).not.toContain(nodeId.apiEndpoint);
    expect(from(g.root!)).toContain(nodeId.apiFn);
    const caller = nodeId.caller("student/student/find");
    expect(from(nodeId.apiFn)).toEqual([nodeId.inputFields, nodeId.outputFields, nodeId.apiEmits, nodeId.apiErrors, caller]);
    expect(g.nodes.find((n) => n.id === caller)!.data).toMatchObject({ variant: "feature", sub: "calls it at step 3", info: { action: { href: expect.stringMatching(/feature\/find#/) } } });
    expect(overlaps(g)).toEqual([]);
    expect(g.focus![caller]).toEqual([g.root, nodeId.apiFn, caller]);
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

  it("draws endpoint, Entry, function, feature, with callers straight into the function", async () => {
    const m = await loadVariant(async (d) => {
      await withFn(d, "name: findStudent, visibility: public");
      await ledgerCalls(d);
    });
    const { g, from, x } = tree(m, FIND_AT);
    const caller = nodeId.caller("fees/ledger/list-balances");
    expect(from(g.root!)).toContain(nodeId.apiFn);
    expect(from(g.root!)).not.toContain(nodeId.api);
    expect(from(nodeId.apiFn)).toEqual([nodeId.api, caller]);
    expect(from(nodeId.api)).toEqual([nodeId.apiEndpoint]);
    const row = [nodeId.inputFields, nodeId.apiEndpoint, nodeId.api, nodeId.apiFn, g.root!].map(x);
    expect(row).toEqual([...row].sort((a, b) => a - b));
    expect(g.nodes.find((n) => n.id === caller)!.data.sub).toMatch(/^Ledger Service · calls it at step/);
    expect(overlaps(g)).toEqual([]);
    // Folding Entry hides the endpoint; the function and its callers stay.
    const folded = tree(m, FIND_AT, [nodeId.api]).g;
    expect(folded.nodes.map((n) => n.id)).toEqual(expect.arrayContaining([nodeId.api, nodeId.apiFn, caller]));
    expect(folded.nodes.map((n) => n.id)).not.toContain(nodeId.apiEndpoint);
    expect(overlaps(folded)).toEqual([]);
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

describe("an endpoint without fn", () => {
  const page = (m: Model, name: string) => pageView(m, { view: "feature", platform: "student", service: "student", feature: name })!;
  it("is warned about on the feature's own page, and nowhere else", async () => {
    const m = await loadVariant(async () => {});
    const find = page(m, "find");
    expect(find.overview.warning).toEqual({ text: expect.stringContaining("No entry function"), fix: "entry:\n  fn: { name: find, visibility: private }" });
    expect(find.tree!.root.data.info!.warning).toEqual(find.overview.warning);
    expect(JSON.stringify(find.lists)).not.toContain("No entry function");
    expect(m.diagnostics).toEqual([]);
    const others = [pageView(m, { view: "home" }), pageView(m, { view: "platform", platform: "student" }), pageView(m, { view: "service", platform: "student", service: "student" })];
    expect(JSON.stringify(others)).not.toContain("No entry function");
  });

  it("is not warned about once it has one, with fn alone, or on an archived line", async () => {
    const m = await loadVariant(async (d) => {
      await addLookup(d);
      await replaceIn(d, FIND, "entry:\n", "entry:\n  fn: { name: findStudent, visibility: private }\n");
    });
    expect(page(m, "find").overview.warning).toBeUndefined();
    expect(page(m, "lookup").overview.warning).toBeUndefined();
    const V1 = `${SVC}/features/register/v1/feature.yaml`;
    const old = await loadVariant((d) => replaceIn(d, V1, /^status: .*$/m, "status: archived"));
    expect(page(m, "register@v1").overview.warning).toBeDefined();
    expect(page(old, "register@v1").overview.warning).toBeUndefined();
  });
});

describe("sends as a list of inputs", () => {
  const CALLER = `${SVC}/features/filter/v1/feature.yaml`;
  /** What check says when filter's first step calls `to` with `sends`. */
  const said = async (to: string, sends: string, more: (d: string) => Promise<void> = async () => {}) => {
    const m = await loadVariant(async (d) => {
      await more(d);
      await replaceIn(d, CALLER, /^( *)- id: (.*)$/m, `$1- id: $2\n$1  calls: [{ to: ${to}, sends: ${sends} }]`);
    });
    return { m, said: m.diagnostics.map((x) => `${x.severity}: ${x.message} ${x.hint}`) };
  };

  it("passes names the contract has, and keeps them as text on the call", async () => {
    const r = await said("student/student/find", "[id, lastName]");
    expect(r.said).toEqual([]);
    expect(feature(r.m, "student/student/filter").steps[0].calls[0]).toMatchObject({ sends: "id, lastName", inProcess: true });
    expect((await said("student/student/find", "anything at all")).said).toEqual([]);
  });

  it("reports a name the contract does not have, at that name", async () => {
    const r = await said("student/student/find", "[id, lastname]");
    expect(r.said).toEqual(['error: Step "validate-filters" sends "lastname" to Find student, which has no such input. Did you mean "lastName"?']);
    expect(r.m.diagnostics[0].file).toContain("filter/v1/feature.yaml");
  });

  it("checks the input of a feature with only fn", async () => {
    expect((await said(ADDRESS, "[query]", (d) => addLookup(d))).said).toEqual([]);
    expect((await said(ADDRESS, "[id]", (d) => addLookup(d))).said).toEqual([expect.stringContaining("Its inputs are: query.")]);
  });

  it("reports a list sent to a feature a clock starts", async () => {
    const scheduled = (d: string) => replaceIn(d, FIND, "  http: findStudent\n", "  schedule: { every: 1h }\n");
    expect((await said("student/student/find", "[id]", scheduled)).said).toContainEqual(expect.stringMatching(/^error: .*takes no input\. Remove sends/));
  });

  it("reports a list on a call that is not a direct call to a feature", async () => {
    expect((await said("student-db", "[id]")).said).toContainEqual(expect.stringMatching(/^error: .*lists what it sends to Student DB.*Write it as text: sends: "id"\.$/));
  });
});

describe("the contract is the function's input", () => {
  it("shows it on the function, and rejects a second copy", async () => {
    const m = await loadVariant((d) => replaceIn(d, FIND, "entry:\n", "entry:\n  fn: { name: findStudent, visibility: private }\n"));
    const f = feature(m, "student/student/find");
    const rows = Object.fromEntries(featureSpec(m, f).fn!.data.info!.rows!);
    expect(rows.Takes).toBe(`${f.entry.input.map((x) => x.name).join(", ")} · from the contract`);
    expect(rows.Returns).toBe(`${f.entry.output.map((x) => x.name).join(", ")} · from the contract`);
    const twice = await loadVariant((d) => replaceIn(d, FIND, "entry:\n", "entry:\n  fn: { name: findStudent, visibility: private, input: [{ name: id, type: string }] }\n"));
    expect(twice.diagnostics.map((x) => x.message)).toContainEqual(expect.stringContaining("to reshape the input, add a step"));
  });
});

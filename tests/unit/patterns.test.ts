import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findInText, where } from "@/core/code-search";
import { briefMarkdown, featureBrief } from "@/core/context";
import { featureSpec } from "@/core/graph/views/feature";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, Model, Service } from "@/core/model/types";
import { PATTERN_IDS, PATTERNS, STYLES } from "@/core/patterns";
import { Checkout } from "../../scripts/code/checkout";
import { verify } from "../../scripts/code/verify";
import { FIXTURES, loadVariant, replaceIn, SAMPLE } from "./helpers";

const FIND = "platforms/student/services/student/features/find/v1/feature.yaml";
const SERVICE = "platforms/student/services/student/service.yaml";
const MAP = "../code-map/student/student.yaml";
const LOOKUP = "    out: [LookupPlan]\n";

/** The fixture's find feature, with a pattern on its pick-lookup step. */
const withPattern = (yaml: string, map = "") => loadVariant(async (d) => {
  await replaceIn(d, FIND, LOOKUP, `${LOOKUP}    pattern:\n${yaml.replace(/^/gm, "      ")}\n`);
  if (map) await replaceIn(d, MAP, /$/, map);
});
const STRATEGY = "use: strategy\nwhy: Two ways to look.\nroles:\n  strategy: lookup\n  variant: [by-id, by-name]";
const P = "student/student/find@v1#pick-lookup";
const LINKS = `\n${P}: src/pick.ts#pick\n${P}/lookup: src/lookup.ts#Lookup\n${P}/by-id: src/by-id.ts#ById\n${P}/by-name: src/by-name.ts#ByName\n`;

describe("the catalogue", () => {
  it.each(PATTERN_IDS)("%s has rules that name only its roles", (id) => {
    for (const [a, , b] of PATTERNS[id].rules) for (const r of [a, b]) expect(["host", ...Object.keys(PATTERNS[id].roles)]).toContain(r);
  });
  it.each(Object.values(STYLES))("$name has rules that name only its layers", (s) => {
    for (const pair of s.avoids) for (const l of pair) expect(Object.keys(s.layers)).toContain(l);
  });
});

describe("pattern: in a design", () => {
  it("is clean, tagged on the diagram and explained in the brief", async () => {
    const m = await withPattern(STRATEGY, LINKS);
    expect(m.diagnostics).toEqual([]);
    const f = m.entities["student/student/find"] as Feature;
    expect(f.steps[1].pattern!.parts.map((p) => p.id)).toEqual(["pick-lookup/lookup", "pick-lookup/by-id", "pick-lookup/by-name"]);
    expect(JSON.stringify(featureSpec(m, f))).toContain('"pattern":"Strategy"');
    const text = briefMarkdown(featureBrief(m, f.address));
    expect(text).toContain("**Strategy** at Pick lookup. Why: Two ways to look.");
    expect(text).toContain("guide: its own code does not depend on by-id, by-name");
    expect(text).toMatch(/variant, the ways: by-id \(`[^`]*src\/by-id\.ts#ById`\)/);
    expect(text).toContain("[pattern] Strategy at Pick lookup: run the same tests against every variant");
  });

  it.each([
    ["a missing role", STRATEGY.replace("  strategy: lookup\n", ""), /does not say what its strategy is/],
    ["an unknown role", STRATEGY.replace("variant:", "variants:"), /has no role "variants"/],
    ["one variant", STRATEGY.replace(", by-name", ""), /has 1 variant, and needs at least 2/],
    ["two of one thing", STRATEGY.replace("strategy: lookup", "strategy: [lookup, look]"), /lists 2 names as its strategy/],
    ["a name used twice", STRATEGY.replace("by-name", "lookup"), /names the part "lookup" twice/],
    ["a call that isn't there", "use: adapter\nwhy: x\nroles: { port: a, adapter: b, wraps: nope }", /names "nope" as its wraps, which is not a call of it/],
    ["an unknown pattern", STRATEGY.replace("use: strategy", "use: singleton"), /strategy/],
    ["no reason", STRATEGY.replace("why: Two ways to look.\n", ""), /why/],
  ])("refuses %s", async (_, yaml, message) => {
    const errors = (await withPattern(yaml)).diagnostics.filter((d) => d.severity === "error");
    expect(errors.map((d) => `${d.message} ${d.hint ?? ""}`).join("\n")).toMatch(message);
  });

  /** The fixture's find, with pick-lookup and query-students in a group with this pattern. */
  const group = (pattern: string, edit: (inner: string) => string = (x) => x, extra = "") => loadVariant(async (d) => {
    const file = path.join(d, FIND);
    const [head, tail] = readFileSync(file, "utf8").split("  - id: pick-lookup\n");
    const [pick, query] = tail.split("  - id: query-students\n");
    const [body, rest] = query.split("  - id: shape-response\n");
    const inner = `  - id: pick-lookup\n${pick}  - id: query-students\n${body}`.replace(/^(?=.)/gm, "  ");
    writeFileSync(file, `${head}  - group: Look\n    id: look\n${extra}    pattern: ${pattern}\n    steps:\n${edit(inner)}  - id: shape-response\n${rest}`);
  });
  const WAYS = "{ use: strategy, why: x, roles: { strategy: way, variant: [pick-lookup, query-students] } }";
  const inARow = /has variants that run one after the other: "query-students" comes after "pick-lookup"/;

  it("refuses variants that are steps in a row, with the ways out", async () => {
    const m = await group(WAYS);
    expect((m.entities["student/student/find"] as Feature).groups[0].pattern!.parts.map((p) => p.id)).toEqual(["look/way"]);
    expect(m.diagnostics).toEqual([expect.objectContaining({ severity: "error", message: expect.stringMatching(inARow), hint: expect.stringContaining("Make them one step") })]);
    expect((await group(WAYS.replace("strategy, why", "template-method, why").replace("strategy: way", "skeleton: way"))).diagnostics[0].message).toMatch(inARow);
  });
  it("takes variants that a branch picks from, or that run side by side", async () => {
    // Each jumps past the other, to the step after the group. What the steps hand on is not the point here.
    const picker = "    - id: choose\n      kind: processing\n      label: Choose\n      does: Picks a way.\n      next:\n        when:\n          - id given -> pick-lookup\n          - else -> query-students\n";
    const branched = await group(WAYS, (x) => picker + x.replace("      out: [LookupPlan]\n", "      out: [LookupPlan]\n      next: [{ to: shape-response }]\n"));
    expect(branched.diagnostics.map((d) => d.message).join("\n")).not.toMatch(/one after the other/);
    expect((branched.entities["student/student/find"] as Feature).flow.some((l) => l.from === "choose" && l.to === "query-students")).toBe(true);
    const parallel = await group(WAYS, undefined, "    parallel: true\n");
    expect((parallel.entities["student/student/find"] as Feature).groups[0].parallel).toBe(true);
    expect(parallel.diagnostics.map((d) => d.message).join("\n")).not.toMatch(/one after the other/);
  });
  it("refuses a variant that isn't in the group, and a pattern for steps only", async () => {
    const wrong = await group(WAYS.replace("query-students", "query-student"));
    expect(wrong.diagnostics[0]).toMatchObject({ severity: "error", message: expect.stringContaining("not a step of it"), hint: expect.stringContaining("Did you mean query-students?") });
    const step = await group("{ use: decorator, why: x, roles: { component: a, decorator: b } }");
    expect(step.diagnostics[0].message).toContain("it goes on a step");
  });

  it("warns about a link to a part that isn't there", async () => {
    const m = await withPattern(STRATEGY, `\n${P}/by-idd: src/x.ts#X\n`);
    expect(m.diagnostics).toEqual([expect.objectContaining({ severity: "warning", file: MAP, hint: expect.stringContaining("by-id") })]);
  });
});

describe("code verify", () => {
  let dir: string;
  beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "parts-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const write = (f: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  };
  const states = (m: Model, of: string) => verify(m, "student/student", new Checkout(dir, "")).checks.filter((c) => c.entry.address.startsWith(of)).map((c) => c.state);

  it("says whether a linked part exists, and never judges how the code is arranged", async () => {
    const m = await withPattern(STRATEGY, LINKS);
    write("src/pick.ts", 'import { ById } from "./by-id";\nexport function pick() { return new ById(); }\n');
    write("src/lookup.ts", "export interface Lookup {}\n");
    write("src/by-id.ts", "export class ById {}\n");
    write("src/by-name.ts", "export class ByName {}\n");
    expect(states(m, "student/student/find#pick-lookup")).toEqual(["built", "built", "built", "built"]);
    rmSync(path.join(dir, "src/by-name.ts"));
    expect(states(m, "student/student/find#pick-lookup/by-name")).toEqual(["broken"]);
  });

  it("takes a layer's folder, and an unlinked layer is no failure", async () => {
    const style = (links: string) => loadVariant(async (d) => {
      await replaceIn(d, SERVICE, /^runtime: .*$/m, "runtime: Node.js\nstyle: mvc");
      await replaceIn(d, MAP, /$/, links);
    });
    const none = await style("");
    expect(none.diagnostics).toEqual([]);
    expect((none.entities["student/student"] as Service).layers).toHaveLength(3);
    expect(states(none, "student/student#")).toEqual([]);
    const m = await style("\nstudent/student#controller: src/controller\nstudent/student#service: src/service\n");
    write("src/controller/c.ts", "export const c = 1;\n");
    expect(states(m, "student/student#")).toEqual(["built", "broken"]);
  });
});

/** examples/library-loans: the design is clean next to the fixtures, and all the Spring Boot code it links to is there. */
describe("the Loans sample", () => {
  const sample = path.resolve(__dirname, "../../examples/library-loans");
  const load = async () => {
    const base = mkdtempSync(path.join(tmpdir(), "loans-"));
    try {
      cpSync(SAMPLE, path.join(base, "architecture"), { recursive: true });
      cpSync(path.join(FIXTURES, "code-map"), path.join(base, "code-map"), { recursive: true });
      cpSync(path.join(sample, "design"), base, { recursive: true });
      // The sample adds a service to the Library platform of the catalog sample, which is a zip: stand in for it.
      const library = path.join(base, "architecture/platforms/library");
      writeFileSync(path.join(library, "platform.yaml"), "apiVersion: registry/v1\nkind: platform\nid: library\nversion: 0.1.0\nname: Library\nowner: Library team\ndescription: x\n");
      return (await new ArchitectureLoader(path.join(base, "architecture")).load()).model;
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  };

  it("has every linked part and layer built", async () => {
    const m = await load();
    // Only the catalog itself is missing here.
    expect(m.diagnostics.filter((d) => d.severity === "error" && !/catalog/.test(d.message))).toEqual([]);
    const { checks } = verify(m, "library/loans", new Checkout(path.join(sample, "app"), ""));
    expect(checks.length).toBeGreaterThan(20);
    expect(checks.filter((c) => c.state !== "built")).toEqual([]);
  });

  it("where takes a part or a layer, and a trace never answers with a layer", async () => {
    const m = await load();
    expect(where(m, "library/loans/borrow-book#check-book/catalog-client")).toMatchObject({ hits: [{ entry: { code: [{ symbol: "CatalogClient" }] } }] });
    expect(where(m, "library/loans#domain")).toMatchObject({ hits: [{ entry: { kind: "layer" } }] });
    expect(where(m, "library/loans#dommain")).toMatchObject({ error: expect.stringContaining("no layer") });
    const hits = findInText(m, "at com.example.loans.adapters.catalog.CatalogClient.find(CatalogClient.java:33)\n");
    expect(hits.map((h) => h.entry.kind)).toEqual(["part"]);
  });
});

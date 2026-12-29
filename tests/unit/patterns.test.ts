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
    expect(text).toContain("rule: its own code never names by-id, by-name");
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

  it("takes a group's steps as variants, and refuses one that isn't in it, or a pattern for steps only", async () => {
    const group = (pattern: string) => loadVariant(async (d) => {
      const file = path.join(d, FIND);
      const [head, tail] = readFileSync(file, "utf8").split("  - id: pick-lookup\n");
      const [pick, query] = tail.split("  - id: query-students\n");
      const [body, rest] = query.split("  - id: shape-response\n");
      const inner = (`  - id: pick-lookup\n${pick}  - id: query-students\n${body}`).replace(/^(?=.)/gm, "  ");
      writeFileSync(file, `${head}  - group: Look\n    id: look\n    pattern: ${pattern}\n    steps:\n${inner}  - id: shape-response\n${rest}`);
    });
    const ok = await group("{ use: strategy, why: x, roles: { strategy: way, variant: [pick-lookup, query-students] } }");
    expect(ok.diagnostics).toEqual([]);
    expect((ok.entities["student/student/find"] as Feature).groups[0].pattern!.parts.map((p) => p.id)).toEqual(["look/way"]);
    const wrong = await group("{ use: strategy, why: x, roles: { strategy: way, variant: [pick-lookup, query-student] } }");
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
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "shape-"));
    for (const [f, text] of Object.entries({
      "pick.ts": 'import type { Lookup } from "./lookup";\nexport function pick(all: Lookup[]) { return all[0]; }\n',
      "lookup.ts": "export interface Lookup { run(): void }\n",
      "by-id.ts": 'import type { Lookup } from "./lookup";\nexport class ById implements Lookup { run() {} }\n',
      "by-name.ts": 'import type { Lookup } from "./lookup";\nexport class ByName implements Lookup { run() {} }\n',
    })) write(`src/${f}`, text);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const write = (f: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  };
  const shape = (m: Model) => verify(m, "student/student", new Checkout(dir, "")).shape;

  it("holds when the code has the shape, and says which file breaks it", async () => {
    const m = await withPattern(STRATEGY, LINKS);
    expect(shape(m)).toEqual([{ address: "student/student/find#pick-lookup", what: "Strategy", state: "holds" }]);
    write("src/pick.ts", '// ById is fine in a comment\nimport type { Lookup } from "./lookup";\nexport function pick(all: Lookup[]) { return all[0]; }\n');
    expect(shape(m)[0].state).toBe("holds");
    write("src/pick.ts", 'import type { Lookup } from "./lookup";\nimport { ById } from "./by-id";\nexport function pick(): Lookup { return new ById(); }\n');
    expect(shape(m)[0]).toMatchObject({ state: "broken", why: "pick-lookup (src/pick.ts) names ById, which it should not know (role: variant)" });
    write("src/pick.ts", "export function pick() {}\n");
    expect(shape(m)[0]).toMatchObject({ state: "broken", why: "pick-lookup (src/pick.ts) never names Lookup (role: strategy)" });
  });
  it("is unsure when two roles share a file, and broken on a live feature when a part has no link", async () => {
    expect(shape(await withPattern(STRATEGY, LINKS.replace("src/by-id.ts", "src/lookup.ts")))[0]).toMatchObject({ state: "unsure", why: expect.stringContaining("both in src/lookup.ts") });
    expect(shape(await withPattern(STRATEGY, LINKS.replace(/.*by-name.*\n/, "")))[0]).toMatchObject({ state: "broken", why: "by-name has no code link" });
  });

  it.each([
    ["a relative import", "src/service/a.ts", 'import { c } from "../controller/c";\n'],
    ["a package", "src/service/A.java", "import com.acme.src.controller.C;\n"],
    ["a module path", "src/service/a.rs", "use crate::src::controller::C;\n"],
  ])("finds a layer that uses the wrong one by %s", async (_, file, text) => {
    const m = await loadVariant(async (d) => {
      await replaceIn(d, SERVICE, /^runtime: .*$/m, "runtime: Node.js\nstyle: mvc");
      await replaceIn(d, MAP, /$/, "\nstudent/student#controller: src/controller\nstudent/student#service: src/service\nstudent/student#repository: src/repository\n");
    });
    expect(m.diagnostics).toEqual([]);
    expect((m.entities["student/student"] as Service).layers).toHaveLength(3);
    write("src/controller/c.ts", 'import { a } from "../service/a";\n');
    write("src/repository/r.ts", "export const r = 1;\n");
    write("src/service/ok.ts", 'import { r } from "../repository/r";\n');
    const style = () => shape(m).find((x) => x.address === "student/student")!;
    expect(style()).toMatchObject({ what: "MVC", state: "holds" });
    write(file, text);
    expect(style()).toMatchObject({ state: "broken", why: `service uses controller: ${file}` });
  });
});

/** examples/library-loans: the design is clean next to the fixtures, and its Spring Boot code has the shape it asks for. */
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

  it("has every linked part built, and every pattern and its style hold", async () => {
    const m = await load();
    // Only the catalog itself is missing here.
    expect(m.diagnostics.filter((d) => d.severity === "error" && !/catalog/.test(d.message))).toEqual([]);
    const { checks, shape } = verify(m, "library/loans", new Checkout(path.join(sample, "app"), ""));
    expect(checks.filter((c) => c.state !== "built")).toEqual([]);
    expect(shape.map((s) => [s.what, s.state])).toEqual([["Adapter", "holds"], ["Facade", "holds"], ["Strategy", "holds"], ["Factory", "holds"], ["Ports and adapters", "holds"]]);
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

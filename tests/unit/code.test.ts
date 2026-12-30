import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { browseUrl, codeProblem, parseCode, parseRepo, repoOf } from "@/core/code-ref";
import { find, findInText, locate, where } from "@/core/code-search";
import { briefMarkdown, featureBrief } from "@/core/context";
import { featureInfo } from "@/core/graph/info";
import { featureSpec } from "@/core/graph/views/feature";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, FunctionEntity, Model } from "@/core/model/types";
import { searchIndex } from "@/core/search";
import { Checkout, hasCtags } from "../../scripts/code/checkout";

import { run } from "../../scripts/code/run";
import { unbuilt } from "../../scripts/code/ship";
import { checkLink, verify } from "../../scripts/code/verify";
import { exportGroup } from "../../scripts/scaffold/export";
import { version } from "../../scripts/scaffold/version";
import { FIXTURES, loadVariant, replaceIn, SAMPLE } from "./helpers";

const MAP = "../code-map/student/student.yaml";
const FIND = "platforms/student/services/student/features/find/v1/feature.yaml";
const SERVICE = "platforms/student/services/student/service.yaml";
const POLYGLOT = path.join(FIXTURES, "polyglot");
const QUERY = "student/student/find#query-students";

describe("a code link", () => {
  it.each([
    "src/find/repository.ts#StudentRepository.search", "internal/repo.go#(*Repo).Search", "src/repo.rs#Repo::search", "lib/repo.rb#Repo#exists?",
    "db/procedures/find_student.sql", "app/[id]/page.tsx", "my folder/x.cs#Find<T>(string, int)",
  ])("takes %s", (c) => expect(codeProblem(c)).toBeNull());
  it.each([
    ["/srv/app/x.ts", /relative/], ["C:/x.cs", /relative/], ["../x.ts", /without/], ["a//b.ts", /without/], ["./x.ts", /without/], ["src\\x.ts", /forward slashes/],
    ["https://github.com/a/b/x.ts", /not a URL/], ["src/x.ts:42", /line/], ["src/x.ts:42:7", /line/], ["src/x.ts#L42", /line/], ["src/x.ts#search:42", /line/], ["#search", /file path/], ["src/x.ts#", /nothing after/], ["src/x.ts#a\tb", /one line/],
  ])("refuses %s", (c, why) => expect(codeProblem(c)).toMatch(why));

  it("reads repo: on any host, and links only where the URL is known", () => {
    const c = parseCode("src/a b.ts#x");
    expect(browseUrl(parseRepo("github.com/o/mono/services/student"), c)).toBe("https://github.com/o/mono/blob/HEAD/services/student/src/a%20b.ts");
    expect(browseUrl(parseRepo("https://gitlab.com/g/sub/name.git//svc"), c)).toBe("https://gitlab.com/g/sub/name/-/blob/HEAD/svc/src/a%20b.ts");
    expect(browseUrl(parseRepo("bitbucket.org/o/n"), c)).toBe("https://bitbucket.org/o/n/src/HEAD/src/a%20b.ts");
    expect(parseRepo("git.example.com/o/n")).toEqual({ host: "git.example.com", name: "o/n", folder: "" });
    expect(browseUrl(parseRepo("git.example.com/o/n"), c)).toBeUndefined();
    for (const no of [undefined, "Owned elsewhere · x.svc", "github.com/only", "github.com/o/n/../x"]) expect(parseRepo(no)).toBeNull();
  });

  it("reports a wrong link at its line, in a string or a list, and still draws the diagram", async () => {
    const m = await loadVariant((d) => replaceIn(d, MAP, "src/find/shape.ts#toStudents", "[src/find/shape.ts#toStudents, /etc/x]"));
    expect(m.diagnostics).toEqual([expect.objectContaining({ file: MAP, line: 7, severity: "error", message: expect.stringMatching(/shape-response must be a path relative/) })]);
    expect((m.entities["student/student/find"] as Feature).steps).toHaveLength(5);
    const broken = await loadVariant((d) => replaceIn(d, MAP, "student/student/find@v1:", "student/student/find@v1: [:"));
    expect(broken.diagnostics.every((d) => d.file === MAP && d.message.startsWith("Not valid YAML"))).toBe(true);
  });

  it("warns about an address that names nothing, and says which was meant", async () => {
    const m = await loadVariant((d) => replaceIn(d, FIND, "id: shape-response", "id: shape-reply"));
    const stale = m.diagnostics.filter((d) => d.file === MAP);
    expect(stale).toEqual([expect.objectContaining({ severity: "warning", line: 7, hint: expect.stringContaining("Did you mean student/student/find@v1#shape-reply?") })]);
    // Without its line, a link would move when another line becomes the default.
    const bare = await loadVariant((d) => replaceIn(d, MAP, "find@v1#validate-query", "find#validate-query"));
    expect(bare.diagnostics.map((d) => d.hint)).toEqual([expect.stringContaining("Did you mean student/student/find@v1#validate-query?")]);
  });

  it("reports a space before #, which YAML reads as a comment, but takes a real comment", async () => {
    const m = await loadVariant((d) => replaceIn(d, MAP, "src/find/shape.ts#toStudents", "src/find/shape.ts #toStudents"));
    expect(m.diagnostics).toEqual([expect.objectContaining({ file: MAP, line: 7, severity: "error", hint: expect.stringContaining("find@v1#shape-response: src/find/shape.ts#toStudents") })]);
    for (const fine of ["src/find/shape.ts # the whole file", "src/find/shape.ts#toStudents #note"])
      expect((await loadVariant((d) => replaceIn(d, MAP, "src/find/shape.ts#toStudents", fine))).diagnostics).toEqual([]);
  });

  it("has no place in the architecture files", async () => {
    const m = await loadVariant((d) => replaceIn(d, FIND, /^summary:/m, "code: src/x.ts\nsummary:"));
    expect(m.diagnostics.some((d) => d.severity === "error" && d.file === FIND && /unknown.*code/i.test(d.message))).toBe(true);
  });

  it("warns once when there is no repo to start from, and never falls back past free text", async () => {
    const m = await loadVariant((d) => replaceIn(d, SERVICE, "repo: github.com/example-org/student-platform/services/student", "repo: Owned elsewhere · x"));
    expect(m.diagnostics.map((d) => d.message)).toEqual(["Find student has code links, but no repo to find them in."]);
    expect(repoOf(m.entities, "student/student/find")).toBeNull();
    // No repo on the service: its platform's.
    const p = await loadVariant((d) => replaceIn(d, SERVICE, "repo: github.com/example-org/student-platform/services/student\n", ""));
    expect(repoOf(p.entities, "student/student/find")).toEqual({ host: "github.com", name: "example-org/student-platform", folder: "" });
  });
});

describe("what the app and the brief show", () => {
  let m: Model;
  beforeAll(async () => { m = (await new ArchitectureLoader(SAMPLE).load()).model; });

  it("puts source code in the details box, not in the rows", () => {
    const f = m.entities["student/student/find"] as Feature;
    const step = featureSpec(m, f).process.steps.find((s) => s.id === "process:query-students")!.data.info!;
    expect(step.code).toEqual([{ text: "services/student/src/find/repository.ts#StudentRepository.search", href: "https://github.com/example-org/student-platform/blob/HEAD/services/student/src/find/repository.ts", planned: undefined }]);
    expect(featureInfo(m, f).code![0].text).toBe("services/student/src/find/handler.ts#findStudent");
    expect(step.rows!.flat().join()).not.toContain("repository.ts");
  });
  it("finds a step by its file in the app's search", () => {
    expect(searchIndex(m).filter((e) => e.code?.includes("repository.ts")).map((e) => e.href)).toEqual(["/platform/student/service/student/feature/find#process:query-students"]);
  });
  it("adds the source to the brief", () => {
    const md = briefMarkdown(featureBrief(m, "student/student/find"));
    expect(md).toContain("- Source: `services/student/src/find/handler.ts#findStudent`");
    expect(md).toContain("   - source: `services/student/src/find/repository.ts#StudentRepository.search`");
  });
});

describe("from a step to its code, and back", () => {
  let m: Model;
  beforeAll(async () => { m = (await new ArchitectureLoader(SAMPLE).load()).model; });
  const files = (r: ReturnType<typeof where>) => ("error" in r ? r.error : r.hits.map((h) => `${h.entry.code[0].path} [${h.why}]`));

  it.each([QUERY, "student/student/find#Query students", "http://localhost:3000/platform/student/service/student/feature/find#process:query-students", "student/student/find@v1#query-students"])("knows the step written as %s", (t) => {
    expect(files(where(m, t))).toEqual(["src/find/repository.ts [step]"]);
  });
  it("takes a step's number", () => expect(files(where(m, "student/student/find#3"))).toEqual(["src/find/repository.ts [step]"]));
  it("says so when it falls back to the feature", () => expect(files(where(m, "student/student/find#respond"))).toEqual(["src/find/handler.ts [the feature, not the step itself]"]));
  it("falls back to a function the step calls before its feature", async () => {
    const v = await loadVariant((d) => replaceIn(d, MAP, "student/student/find@v1#validate-query: src/find/validate.ts#validateQuery", "lib/shared@v2/validate-uuid: src/uuid.ts#validateUuid"));
    expect(files(where(v, "student/student/find#validate-query"))).toEqual(["src/uuid.ts [a function it calls]"]);
  });
  it("suggests the name that was meant", () => {
    expect(where(m, "student/student/find#query-student")).toEqual({ error: expect.stringContaining("Did you mean query-students?") });
    expect(where(m, "find")).toEqual({ error: expect.stringContaining("Did you mean student/student/find?") });
  });

  it("finds a file name, a symbol, an error code and words, best first", () => {
    expect(find(m, "repository.ts").map((h) => h.entry.address)).toEqual([QUERY]);
    expect(find(m, "toStudents").map((h) => h.entry.address)).toEqual(["student/student/find#shape-response"]);
    expect(find(m, "409")[0].why).toBe("answers 409");
    expect(find(m, "query students lookup")[0].entry.address).toBe(QUERY);
    expect(find(m, "zzzz")).toEqual([]);
  });
});

describe("a stack trace in any language's format", () => {
  const link = (code: string) => loadVariant((d) => replaceIn(d, MAP, "src/find/repository.ts#StudentRepository.search", JSON.stringify(code)));
  it.each([
    ["Node", "src/find/repository.ts#StudentRepository.search", "TypeError: x is undefined\n    at StudentRepository.search (/app/dist/find/repository.js:42:13)\n    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)", 42],
    ["Python", "app/find.py#StudentRepository.search", 'Traceback (most recent call last):\n  File "/srv/app/find.py", line 9, in search\n    return run(plan)\nKeyError: \'id\'', 9],
    ["Java", "src/main/java/find/StudentRepository.java#StudentRepository.search", "java.lang.NullPointerException: null\n\tat find.StudentRepository.search(StudentRepository.java:17)\n\tat java.base/java.lang.Thread.run(Thread.java:833)", 17],
    ["Go", "internal/find/repo.go#(*Repo).Search", "panic: runtime error: nil pointer\n\ngoroutine 1 [running]:\nexample/internal/find.(*Repo).Search(0x0)\n\t/build/internal/find/repo.go:28 +0x1d", 28],
    ["Rust", "src/repo.rs#Repo::search", "thread 'main' panicked at src/repo.rs:7:14:\n   3: student::repo::Repo::search\n             at ./src/repo.rs:7:14", 7],
    ["Ruby", "lib/student_repository.rb#StudentRepository#search", "/app/lib/student_repository.rb:3:in `search': undefined method (NoMethodError)", 3],
    [".NET", "Find/StudentRepository.cs#StudentRepository.Search", "System.NullReferenceException: Object reference\n   at Find.StudentRepository.Search(LookupPlan plan) in C:\\src\\Find\\StudentRepository.cs:line 12", 12],
    ["PHP", "src/StudentRepository.php#StudentRepository::search", "PHP Fatal error:  Uncaught Error in /var/www/src/StudentRepository.php:9\nStack trace:\n#0 /var/www/src/StudentRepository.php(9): StudentRepository->search(Array)", 9],
  ])("%s", async (_, code, trace, line) => {
    const hits = findInText(await link(code), trace);
    expect(hits[0].entry.address).toBe(QUERY);
    expect(hits[0].line).toBe(line);
  });
  it("ignores files that only share a common name", async () => {
    expect(findInText(await link("src/find/index.ts"), "at x (/app/node_modules/pg/lib/index.js:3:1)")).toEqual([]);
    expect(findInText(await link("src/find/repository.ts"), "nothing here")).toEqual([]);
  });
});

const PLACES: [string, string, number][] = [
  ["ts/src/repository.ts", "StudentRepository.search", 13], ["ts/src/repository.ts", "Cache.search", 4], ["ts/src/repository.ts", "toStudent", 21],
  ["py/app/find.py", "StudentRepository.search", 7], ["py/app/find.py", "shape_response", 11], ["go/internal/repo.go", "(*Repo).Search", 7],
  ["java/src/main/StudentRepository.java", "StudentRepository.search", 6], ["java/src/main/StudentRepository.java", "byName", 10], ["java/src/main/HistoryRepository.java", "HistoryRepository.saveHistory", 10], ["java/src/main/HistoryRepository.java", "HistoryRepository.findByIsbn", 13], ["rust/src/repo.rs", "Repo::search", 6],
  ["ruby/lib/student_repository.rb", "StudentRepository#exists?", 6], ["cs/Find/StudentRepository.cs", "StudentRepository.Search", 5],
  ["php/src/StudentRepository.php", "StudentRepository::search", 4], ["sql/find_student.sql", "find_student", 2],
];

describe("in a checkout", () => {
  let dir: string, root: string, repo: string;
  const service = () => path.join(repo, "services/student");
  const call = async (args: string[], stdin = "") => {
    const lines: string[] = [];
    const code = await run(args, { root, out: (l) => lines.push(l), stdin: () => stdin });
    return { code, text: lines.join("\n"), lines };
  };
  const write = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(service(), rel)), { recursive: true });
    writeFileSync(path.join(service(), rel), text);
  };
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "code-"));
    root = path.join(dir, "architecture");
    repo = path.join(dir, "repo");
    cpSync(SAMPLE, root, { recursive: true });
    cpSync(path.join(FIXTURES, "code-map"), path.join(dir, "code-map"), { recursive: true });
    write("src/find/handler.ts", "export async function findStudent() {}\n");
    write("src/find/validate.ts", "export function validateQuery(q: unknown) { return q; }\n");
    write("src/find/repository.ts", readFileSync(path.join(POLYGLOT, "ts/src/repository.ts"), "utf8"));
    write("src/find/shape.ts", "export const toStudents = (rows: Row[]) => rows;\n");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it.each(PLACES)("finds %s %s without Ctags", (file, symbol, line) => {
    expect(locate(readFileSync(path.join(POLYGLOT, file), "utf8"), symbol)).toEqual({ line, declared: true });
  });
  it.runIf(hasCtags()).each(PLACES)("finds %s %s with Ctags", (file, symbol, line) => {
    expect(new Checkout(POLYGLOT, "").place(file, symbol)).toEqual({ line, declared: true });
  });

  it("where gives the line it is on now", async () => {
    const r = await call(["where", QUERY, "--repo", repo]);
    expect(r).toEqual({ code: 0, text: `services/student/src/find/repository.ts:13  StudentRepository.search  <- ${QUERY}  [step]`, lines: [expect.any(String)] });
    expect((await call(["where", "student/student/register#save-student"])).code).toBe(1);
  });
  it("find - reads a trace, and never prints more than five lines and a count", async () => {
    expect((await call(["find", "-"], "at x (/app/dist/find/shape.js:1:2)")).text).toContain("find#shape-response");
    expect((await call(["find", "student"])).lines.length).toBeLessThanOrEqual(6);
    expect(await call(["find", "student"])).toEqual(await call(["find", "student"]));
  });

  it("verify passes, follows a moved function, and fails on a broken link", async () => {
    const ok = await call(["verify", "student/student", "--repo", repo]);
    expect(ok.code).toBe(0);
    expect(ok.text).toMatch(/^student\/student: built 4 of 4 linked · \d+ step\(s\) with no link \(--all lists them\)$/);
    mkdirSync(path.join(service(), "src/db"));
    renameSync(path.join(service(), "src/find/repository.ts"), path.join(service(), "src/db/repository.ts"));
    writeFileSync(path.join(service(), "src/find/shape.ts"), "export const other = 1;\n");
    const bad = await call(["verify", "student/student", "--repo", repo]);
    expect(bad.code).toBe(1);
    expect(bad.text).toContain("broken  student/student/find#query-students  src/find/repository.ts#StudentRepository.search  (no file src/find/repository.ts; now in src/db/repository.ts#StudentRepository.search?)");
    expect(bad.text).toContain("(no toStudents in src/find/shape.ts)");
  });
  it("calls a name that is only used there unsure, when another file declares it", async () => {
    write("src/find/shape.ts", 'import { toStudents } from "./moved";\n');
    write("src/find/moved.ts", "export function toStudents() {}\n");
    const r = await call(["verify", "student/student", "--repo", repo]);
    expect(r.code).toBe(0);
    expect(r.text).toContain("unsure  student/student/find#shape-response");
  });

  it.each([["a comment", "// TODO: bring back toStudents\n"], ["a log text", 'log("toStudents failed");\n']])("never calls code built when only %s names it", async (_, text) => {
    write("src/find/shape.ts", text);
    const r = await call(["verify", "student/student", "--repo", repo]);
    expect(r.text).toContain("unsure  student/student/find#shape-response");
    expect(r.text).toContain("built 3 of 4 linked, 1 unsure");
    const ship = await unbuilt(root, "student/student/find", repo);
    expect([ship.missing.length, ship.unsure.length]).toEqual([0, 1]);
  });
  it.each(PLACES)("calls %s %s built", async (file, symbol) => {
    const entry = { kind: "step", address: "a/b/c#d", owner: "a/b/c", label: "", code: [], planned: false } as const;
    expect(checkLink(new Checkout(POLYGLOT, ""), { ...entry, code: [] }, { path: file, symbol }).state).toBe("built");
  });

  it("never reads outside the checkout, and refuses a folder that isn't its root", async () => {
    writeFileSync(path.join(dir, "secret.ts"), "export function findStudent() {}");
    rmSync(path.join(service(), "src/find/handler.ts"));
    symlinkSync(path.join(dir, "secret.ts"), path.join(service(), "src/find/handler.ts"));
    const c = new Checkout(repo, "services/student");
    expect(c.read("src/find/handler.ts")).toBeNull();
    expect(c.read("../../../secret.ts")).toBeNull();
    expect(c.files()).not.toContain("src/find/handler.ts");
    await expect(call(["verify", "student/student", "--repo", service()])).rejects.toThrow(/has no services\/student/);
  });

  it("links a feature's tests, shows them in the details and the brief, and verifies them", async () => {
    write("test/find.test.ts", "it('finds')\n");
    expect((await call(["where", "student/student/find#tests"])).code).toBe(1);
    expect((await call(["set", "student/student/find#tests", "test/find.test.ts", "--repo", repo])).code).toBe(0);
    expect(readFileSync(path.join(root, MAP), "utf8")).toContain("\nstudent/student/find@v1#tests: test/find.test.ts\n");
    expect((await call(["where", "student/student/find#tests"])).text).toBe("services/student/test/find.test.ts  <- student/student/find#tests  [its tests]");
    expect((await call(["find", "find.test.ts"])).text).toContain("student/student/find#tests");
    const { model } = await new ArchitectureLoader(root).load();
    expect(model.diagnostics).toEqual([]);
    const f = model.entities["student/student/find"] as Feature;
    expect(featureInfo(model, f).tests).toEqual([{ text: "services/student/test/find.test.ts", href: expect.stringContaining("/test/find.test.ts"), planned: undefined }]);
    expect(featureBrief(model, f.address).tests).toEqual(["services/student/test/find.test.ts"]);
    rmSync(path.join(repo, "services/student/test/find.test.ts"));
    expect((await call(["verify", "student/student", "--repo", repo])).text).toMatch(/broken {2}student\/student\/find#tests/);
    await expect(call(["set", "student/student/fn/get-additional-data#tests", "x.ts"])).rejects.toThrow(/no step or group "tests"/);
  });

  it("set writes only the code map, keeps every comment, and check stays clean", async () => {
    const file = path.join(root, MAP);
    const design = path.join(root, "platforms/student/services/student/features/register/v2/feature.yaml");
    const [before, drawn] = [file, design].map((f) => readFileSync(f, "utf8"));
    const added = () => readFileSync(file, "utf8").split("\n").filter((l) => !before.split("\n").includes(l));
    write("src/register/save.ts", "export async function saveStudent() {}\n");
    expect((await call(["set", "student/student/register#save-student", "src/register/nope.ts#saveStudent", "--repo", repo])).text).toContain("found src/register/save.ts#saveStudent");
    expect(added()).toEqual([]);
    expect((await call(["set", "student/student/register#save-student", "src/register/save.ts#saveStudent", "--repo", repo])).text).toContain("(code-map/student/student.yaml)");
    expect(added()).toEqual(["student/student/register@v2#save-student: src/register/save.ts#saveStudent"]);
    expect(readFileSync(design, "utf8")).toBe(drawn);
    // Again with two links: replaced, not added. A symbol with a comma in it is quoted.
    await call(["set", "student/student/register#save-student", "a.cs#Save(string, int)", "b.go#(*Repo).Save"]);
    expect(added()).toHaveLength(1);
    // A library's functions go to a file of their own.
    await call(["set", "lib/shared/validate-uuid", "src/uuid.ts#validateUuid"]);
    expect(readFileSync(path.join(dir, "code-map/libraries/shared.yaml"), "utf8")).toContain("\nlib/shared@v2/validate-uuid: src/uuid.ts#validateUuid\n");
    const { model } = await new ArchitectureLoader(root).load();
    expect(model.diagnostics.filter((d) => !d.message.includes("no repo"))).toEqual([]);
    expect((model.entities["student/student/register"] as Feature).steps.find((s) => s.id === "save-student")!.code).toEqual([{ path: "a.cs", symbol: "Save(string, int)" }, { path: "b.go", symbol: "(*Repo).Save" }]);
    await expect(call(["set", QUERY, "x.ts", "--planned"])).rejects.toThrow(/is served/);
    await expect(call(["set", QUERY, "x.ts:3"])).rejects.toThrow(/line/);
  });

  it("a new line of a feature starts with the links of the line it copies", async () => {
    const changes = version({ root, address: "student/student/find", major: true });
    expect(changes.at(-1)).toEqual({ path: MAP, action: "updated" });
    const { model } = await new ArchitectureLoader(root).load();
    expect(model.diagnostics).toEqual([]);
    expect((model.entities["student/student/find@v2"] as Feature).steps.find((s) => s.id === "query-students")!.code).toEqual([{ path: "src/find/repository.ts", symbol: "StudentRepository.search" }]);
  });

  it("an exported group takes its links to the new function", async () => {
    rmSync(path.join(root, "platforms/student/services/student/functions/get-additional-data.yaml"));
    await call(["set", "student/student/register#get-additional-data", "src/register/data.ts"]);
    await call(["set", "student/student/register#build-record", "src/register/data.ts#build", "src/register/row.ts#toRow"]);
    const changes = await exportGroup({ feature: "student/student/register", group: "get-additional-data", root });
    expect(changes).toContainEqual({ path: MAP, action: "updated" });
    const { model } = await new ArchitectureLoader(root).load();
    expect(model.diagnostics.filter((d) => d.file === MAP)).toEqual([]);
    const fn = model.entities["student/student/fn/get-additional-data"] as FunctionEntity;
    expect(fn.code).toEqual([{ path: "src/register/data.ts" }]);
    expect(fn.steps.find((s) => s.id === "build-record")!.code).toHaveLength(2);
    expect((model.entities["student/student/register"] as Feature).groups.find((g) => g.id === "get-additional-data")!.code).toHaveLength(1);
  });

  it("wrong usage throws, for exit 2", async () => {
    for (const a of [[], ["nope"], ["where"], ["verify", "student/student"], ["verify", "studnt/student", "--repo", "."], ["where", "a/b/c"]]) await expect(call(a)).rejects.toThrow();
  });

  describe("a design that isn't built yet", () => {
    beforeEach(async () => {
      await replaceIn(root, FIND, /^status: live.*$/m, "status: draft");
    });
    it("goes from not built to built, and only a live line breaks", async () => {
      rmSync(path.join(service(), "src/find"), { recursive: true });
      const none = await call(["verify", "student/student", "--repo", repo]);
      expect(none.code).toBe(0);
      expect(none.text).toMatch(/built 0 of 4 linked.*next to build: student\/student\/find/);
      expect(none.text).toContain("not built yet  student/student/find#query-students");
      write("src/find/validate.ts", "export function validateQuery() {}\n");
      expect((await call(["verify", "student/student", "--repo", repo])).text).toContain("built 1 of 4");
      expect((await unbuilt(root, "student/student/find", repo)).missing).toHaveLength(3);
      await replaceIn(root, FIND, "status: draft", "status: live");
      expect((await call(["verify", "student/student", "--repo", repo])).code).toBe(1);
    });
    it("plans a link, and marks it so", async () => {
      expect((await call(["set", "student/student/find#pick-lookup", "src/find/pick.ts#pickLookup", "--repo", repo])).text).toContain("Add --planned");
      expect((await call(["set", "student/student/find#pick-lookup", "src/find/pick.ts#pickLookup", "--planned"])).code).toBe(0);
      const m = (await new ArchitectureLoader(root).load()).model;
      expect(m.diagnostics).toEqual([]);
      expect((await call(["where", "student/student/find#pick-lookup"])).text).toContain("(planned)");
    });
  });
});

it("the sample service in examples/ has the code of every link, and of every step of register and find", async () => {
  const { model } = await new ArchitectureLoader(path.resolve(__dirname, "../../architecture")).load();
  const { checks } = verify(model, "student/student", new Checkout(path.resolve(__dirname, "../.."), "examples/student-service"));
  expect(checks.filter((c) => c.state !== "built")).toEqual([]);
  const steps = (feature: string) => (model.entities[feature] as Feature).steps;
  expect(steps("student/student/register").filter((s) => !s.code?.length)).toEqual([]);
  expect(steps("student/student/find").filter((s) => !s.code?.length).map((s) => s.id)).toEqual(["pick-lookup", "respond"]);
});

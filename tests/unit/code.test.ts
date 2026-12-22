import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { browseUrl, codeProblem, parseCode, parseRepo, repoOf } from "@/core/code-ref";
import { find, findInText, locate, mapText, routeText, suggest, where, entriesOf } from "@/core/code-search";
import { briefMarkdown, featureBrief } from "@/core/context";
import { featureInfo } from "@/core/graph/info";
import { featureSpec } from "@/core/graph/views/feature";
import { functionFingerprint } from "@/core/model/fingerprint";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, Model } from "@/core/model/types";
import { searchIndex } from "@/core/search";
import { Checkout, hasCtags } from "../../scripts/code/checkout";
import { staleMaps } from "../../scripts/code/map";
import { run } from "../../scripts/code/run";
import { unbuilt } from "../../scripts/code/ship";
import { FIXTURES, loadVariant, replaceIn, SAMPLE } from "./helpers";

const FIND = "platforms/student/services/student/features/find/v1/feature.yaml";
const SERVICE = "platforms/student/services/student/service.yaml";
const POLYGLOT = path.join(FIXTURES, "polyglot");
const QUERY = "student/student/find#query-students";

describe("a code: link", () => {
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

  it("reports a wrong link at its line, in a string or a list", async () => {
    const m = await loadVariant((d) => replaceIn(d, FIND, "src/find/shape.ts#toStudents", "[src/find/shape.ts#toStudents, /etc/x]"));
    expect(m.diagnostics.map((d) => `${d.severity}: ${d.message}`)).toEqual(expect.arrayContaining([expect.stringMatching(/error: "processes\.3\.code\.1" must be a path relative/)]));
  });

  it("warns once when there is no repo to start from, and never falls back past free text", async () => {
    const m = await loadVariant((d) => replaceIn(d, SERVICE, "repo: github.com/example-org/student-platform/services/student", "repo: Owned elsewhere · x"));
    expect(m.diagnostics.map((d) => d.message)).toEqual(["Find student has code: links, but no repo to find them in."]);
    expect(repoOf(m.entities, "student/student/find")).toBeNull();
    // No repo on the service: its platform's.
    const p = await loadVariant((d) => replaceIn(d, SERVICE, "repo: github.com/example-org/student-platform/services/student\n", ""));
    expect(repoOf(p.entities, "student/student/find")).toEqual({ host: "github.com", name: "example-org/student-platform", folder: "" });
  });

  it("is not part of a function's design, so moving a file changes no fingerprint", () => {
    const doc = { id: "x", processes: [{ id: "a", label: "A" }, { group: "G", steps: [{ id: "b" }] }] };
    const linked = { ...doc, code: "x.ts", processes: [{ id: "a", label: "A", code: "a.ts#a" }, { group: "G", code: "g.ts", steps: [{ id: "b", code: ["b.ts"] }] }] };
    expect(functionFingerprint(linked)).toBe(functionFingerprint(doc));
    expect(functionFingerprint({ ...doc, id: "y" })).not.toBe(functionFingerprint(doc));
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
    const v = await loadVariant((d) => replaceIn(d, "libraries/shared/v2/functions/validate-uuid.yaml", /^description:/m, "code: src/uuid.ts#validateUuid\ndescription:").then(() => replaceIn(d, FIND, "    code: src/find/validate.ts#validateQuery\n", "")));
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
  const link = (code: string) => loadVariant((d) => replaceIn(d, FIND, "src/find/repository.ts#StudentRepository.search", code));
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
  ["java/src/main/StudentRepository.java", "StudentRepository.search", 6], ["java/src/main/StudentRepository.java", "byName", 10], ["rust/src/repo.rs", "Repo::search", 6],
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
    expect(ok.text).toMatch(/^student\/student: built 4 of 4 linked · \d+ step\(s\) with no code:$/);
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

  it("set writes the link and the reference file, keeps every comment, and check stays clean", async () => {
    const file = path.join(root, "platforms/student/services/student/features/register/v2/feature.yaml");
    const before = readFileSync(file, "utf8");
    write("src/register/save.ts", "export async function saveStudent() {}\n");
    expect((await call(["set", "student/student/register#save-student", "src/register/nope.ts#saveStudent", "--repo", repo])).text).toContain("found src/register/save.ts#saveStudent");
    expect(readFileSync(file, "utf8")).toBe(before);
    expect((await call(["set", "student/student/register#save-student", "src/register/save.ts#saveStudent", "--repo", repo])).code).toBe(0);
    const after = readFileSync(file, "utf8");
    expect(after.split("\n").filter((l) => !before.split("\n").includes(l)).map((l) => l.trim())).toEqual(["code: src/register/save.ts#saveStudent"]);
    // Again with two links: replaced, not added. A symbol with a comma in it is quoted.
    await call(["set", "student/student/register#save-student", "a.cs#Save(string, int)", "b.go#(*Repo).Save"]);
    const { model } = await new ArchitectureLoader(root).load();
    expect(model.diagnostics).toEqual([]);
    expect((model.entities["student/student/register"] as Feature).steps.find((s) => s.id === "save-student")!.code).toEqual([{ path: "a.cs", symbol: "Save(string, int)" }, { path: "b.go", symbol: "(*Repo).Save" }]);
    expect(readFileSync(path.join(dir, "code-map/student/student.tsv"), "utf8")).toContain("step\tstudent/student/register#save-student\tb.go\t(*Repo).Save\tSave student");
    expect(staleMaps(model, path.join(dir, "code-map"))).toEqual([]);
    await expect(call(["set", QUERY, "x.ts", "--planned"])).rejects.toThrow(/is served/);
    await expect(call(["set", QUERY, "x.ts:3"])).rejects.toThrow(/line/);
  });

  it("the reference file is the same every time, and check knows when it is old", async () => {
    await call(["index", "student/student", "--repo", repo]);
    const file = path.join(dir, "code-map/student/student.tsv");
    const text = readFileSync(file, "utf8");
    expect(text.split("\n")[0]).toMatch(/^# student\/student {2}repo=github\.com\/example-org\/student-platform\/services\/student {2}files=4 {2}size=small {2}linked=3\/\d+$/);
    // Without a checkout the last count is kept.
    expect((await call(["index", "student/student"])).text).toContain("up to date");
    expect(readFileSync(file, "utf8")).toBe(text);
    await replaceIn(root, FIND, "label: Pick lookup", "label: Pick a lookup");
    expect(staleMaps((await new ArchitectureLoader(root).load()).model, path.join(dir, "code-map"))).toEqual(["student/student"]);
  });

  it("route picks the search by size", async () => {
    expect((await call(["route", "student/student", "--repo", repo])).text).toMatch(/size=small \(4 files\).*exact name: grep the repo/);
    expect(routeText("a/b", { files: 5000, linked: 1, steps: 2 })).toMatch(/size=large.*exact name: code find.*code suggest/);
    expect((await call(["route", "student/student"])).text).toContain("size=unknown");
  });

  it("suggests likely code from shared words, and writes nothing", async () => {
    write("src/register/check-duplicate.ts", "export async function checkDuplicate(id: string) {}\n");
    write("src/register/publish.ts", "export async function publishStudentRegistered() {}\n");
    write("README.md", "check duplicate check duplicate");
    const before = readFileSync(path.join(root, FIND), "utf8");
    const r = await call(["suggest", "student/student/register#check-duplicate", "--repo", repo]);
    expect(r.code).toBe(0);
    expect(r.lines[0]).toContain("services/student/src/register/check-duplicate.ts:1  checkDuplicate  <- student/student/register#check-duplicate");
    expect(readFileSync(path.join(root, FIND), "utf8")).toBe(before);
  });
  it("says not found when a step and the code share no words", async () => {
    const m = (await new ArchitectureLoader(root).load()).model;
    const e = entriesOf(m).filter((x) => x.address === "student/student/register#check-duplicate");
    expect(suggest(m, e, [{ path: "zz/qq.ts", symbols: ["foo"] }])).toEqual([]);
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
    it("plans a link, and marks it so in the reference file", async () => {
      expect((await call(["set", "student/student/find#pick-lookup", "src/find/pick.ts#pickLookup", "--repo", repo])).text).toContain("Add --planned");
      expect((await call(["set", "student/student/find#pick-lookup", "src/find/pick.ts#pickLookup", "--planned"])).code).toBe(0);
      const m = (await new ArchitectureLoader(root).load()).model;
      expect(m.diagnostics).toEqual([]);
      expect(mapText(m, "student/student", null)).toContain("step\tstudent/student/find#pick-lookup\tsrc/find/pick.ts\tpickLookup\tPick lookup\tplanned");
    });
  });
});

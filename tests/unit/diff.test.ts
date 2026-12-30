import { execFileSync } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { diffMarkdown, unbumpedFiles } from "@/core/diff";
import { diffAgainst } from "../../scripts/diff";
import { version } from "../../scripts/scaffold/version";
import { FIXTURES, replaceIn, SAMPLE } from "./helpers";

const PAY = "platforms/fees/services/payments/features/create-payment/v1/feature.yaml";
const FIND = "platforms/student/services/student/features/find/v1/feature.yaml";

/** A git repo holding the sample, so each test changes files on disk and compares them with the commit. */
let repo: string;
const root = () => path.join(repo, "architecture");
const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
beforeAll(async () => {
  repo = await mkdtemp(path.join(tmpdir(), "registry-diff-test-"));
  await cp(SAMPLE, root(), { recursive: true });
  await cp(path.join(FIXTURES, "code-map"), path.join(repo, "code-map"), { recursive: true });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-qm", "base");
});
afterAll(() => rm(repo, { recursive: true, force: true }));

async function changed(edit: () => Promise<unknown>) {
  try {
    await edit();
    return (await diffAgainst(repo, "main")).diff;
  } finally {
    git("checkout", "-q", "--", ".");
    git("clean", "-qfd");
  }
}

describe("npm run diff", () => {
  it("says nothing changed when nothing did, comments included", async () => {
    const d = await changed(() => replaceIn(root(), PAY, "version: 1.0.2", "version: 1.0.2   # a note"));
    expect(diffMarkdown(d, "main")).toContain("No change to the design.");
  });

  it("names a new side effect, the step it is at, who is affected, and the missing version bump", async () => {
    const d = await changed(() => replaceIn(root(), FIND, /( +)calls:\n( +)- to: student-db\n/, "$1calls:\n$2- id: audit\n$2  to: student-db\n$2  sends: INSERT INTO audit\n$2- to: student-db\n"));
    expect(d.changed).toHaveLength(1);
    expect(d.changed[0]).toMatchObject({ address: "student/student/find@v1", effects: { added: ["creates in Student DB"], removed: [] } });
    expect(d.changed[0].changes).toEqual(["step `query-students`: now calls student/res/student-db"]);
    expect(d.changed[0].callers.length).toBeGreaterThan(0);
    expect(d.unbumped).toEqual([{ file: FIND, was: expect.any(String), now: expect.any(String) }]);
    expect(diffMarkdown(d, "main")).toContain("- new: Find student creates in Student DB");
  });

  it("says when a step takes a pattern", async () => {
    const d = await changed(() => replaceIn(root(), FIND, /( +)- id: query-students\n/, "$&$1  pattern: { use: facade, why: one question, roles: { facade: students, hides: [rows, cache] } }\n"));
    expect(d.problems).toEqual([]);
    expect(d.changed.map((c) => c.changes)).toEqual([['step `query-students`: pattern: nothing → "facade; one question; facade: students; hides: rows, cache"']]);
  });

  it("reports a problem the change makes, and not the ones that were there", async () => {
    const d = await changed(() => replaceIn(root(), PAY, "to: student/student\n", "to: student/nobody\n"));
    expect(d.problems.some((p) => p.severity === "error" && p.message.includes("student/nobody"))).toBe(true);
    expect(d.problems.every((p) => p.file === PAY || p.message.includes("student"))).toBe(true);
  });

  it("shows a new line as added, and a default that moved once, not as a change to both lines", async () => {
    const d = await changed(async () => {
      version({ root: root(), address: "student/student/find", major: true });
      version({ root: root(), address: "student/student/find@v2", status: "live" });
      version({ root: root(), address: "student/student/find@v2", makeDefault: true });
    });
    expect(d.added.map((x) => x.address)).toEqual(["student/student/find@v2"]);
    expect(d.defaults).toEqual([{ address: "student/student/find", from: 1, to: 2 }]);
    expect(d.removed).toEqual([]);
  });

  it("says who called a feature that is gone", async () => {
    const d = await changed(async () => {
      await rm(path.join(root(), "platforms/fees/services/ledger/features/post-entry"), { recursive: true });
      await replaceIn(root(), "platforms/fees/services/ledger/service.yaml", /^ +post-entry: v1\n/m, "");
    });
    expect(d.removed).toMatchObject([{ address: "fees/ledger/post-entry@v1", kind: "feature" }]);
    expect(d.removed[0].callers.join()).toContain("payment-confirmed");
  });

  it("compares with where the branch left its base, not with what the base gained since", async () => {
    git("checkout", "-qb", "work");
    git("checkout", "-q", "main");
    await replaceIn(root(), PAY, "version: 1.0.2", "version: 1.1.0");
    await replaceIn(root(), PAY, /^summary: .*/m, "summary: Changed on main.");
    git("commit", "-qam", "main moves on");
    git("checkout", "-q", "work");
    try {
      expect((await diffAgainst(repo, "main")).diff.changed).toEqual([]);
    } finally {
      git("checkout", "-q", "main");
      git("reset", "-q", "--hard", "HEAD~1");
      git("branch", "-qD", "work");
    }
  });

  it("refuses a ref that does not exist, and never reads one as an option", async () => {
    await expect(diffAgainst(repo, "nope")).rejects.toThrow(/not a branch, tag or commit/);
    await expect(diffAgainst(repo, "--output=x")).rejects.toThrow(/not a branch, tag or commit/);
  });
});

describe("version bumps", () => {
  const files = (text: string) => new Map([["a.yaml", text]]);
  const found = (was: string, now: string) => unbumpedFiles(files(was), files(now)).map((x) => [x.was, x.now]);
  it("wants a higher version for any change of content, in entities and contracts", () => {
    expect(found("version: 1.0.0\nname: A\n", "version: 1.0.0\nname: B\n")).toEqual([["1.0.0", "1.0.0"]]);
    expect(found("version: 1.0.0\nname: A\n", "version: 0.9.0\nname: B\n")).toEqual([["1.0.0", "0.9.0"]]);
    expect(found("version: 1.0.9\nname: A\n", "version: 1.0.10\nname: B\n")).toEqual([]);
    expect(found("version: 1.0.0\nname: A\n", "# note\nname: A\nversion: 1.0.0\n")).toEqual([]);
    expect(found("openapi: 3.1.0\ninfo: { version: 1.0.0 }\npaths: {}\n", "openapi: 3.1.0\ninfo: { version: 1.0.0 }\npaths: { /a: {} }\n")).toEqual([["1.0.0", "1.0.0"]]);
  });
  it("leaves out files with no version, and new ones", () => {
    expect(found("kind: registry\n", "kind: registry\nclients: {}\n")).toEqual([]);
    expect(unbumpedFiles(new Map(), files("version: 1.0.0\n"))).toEqual([]);
  });
});

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import fg from "fast-glob";
import { diffMarkdown, diffModels, type Side } from "../src/core/diff";
import { ArchitectureLoader } from "../src/core/model/load";

/**
 * `npm run diff -- <base-ref>`: what the files on disk change in the design, compared with where this branch
 * left the base. Prints Markdown for a pull request comment and changes nothing.
 *   npm run -s diff -- origin/main
 *   --json      the same as data
 *   --strict    exit 1 when a changed file's version did not go up
 */
const USAGE = "Usage: npm run -s diff -- <base-ref> [--json] [--strict]";
const FOLDERS = ["architecture", "code-map"];

async function sideOf(root: string): Promise<Side> {
  const { model } = await new ArchitectureLoader(root).load();
  const files = (await fg("**/*", { cwd: root, onlyFiles: true })).sort();
  return { model, files: new Map(await Promise.all(files.map(async (f) => [f, await readFile(path.join(root, f), "utf8")] as const))) };
}

/** The architecture and code map of a commit, written to `dir`. */
function extract(repo: string, commit: string, dir: string) {
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });
  const have = FOLDERS.filter((f) => git("ls-tree", commit, "--", f).length);
  if (!have.includes("architecture")) throw new Error(`${commit.slice(0, 9)} has no architecture/ folder to compare with.`);
  execFileSync("tar", ["-xf", "-", "-C", dir], { input: git("archive", "--format=tar", commit, "--", ...have) });
}

export async function diffAgainst(repo: string, ref: string) {
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  let commit: string;
  try {
    commit = git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`);
  } catch {
    throw new Error(`${ref} is not a branch, tag or commit here. Fetch it first: git fetch origin <branch>.`);
  }
  // What the base gained since this branch left it is not this branch's change.
  try {
    commit = git("merge-base", commit, "HEAD");
  } catch {
    // No shared history: compare with the ref itself.
  }
  const dir = mkdtempSync(path.join(tmpdir(), "registry-diff-"));
  try {
    mkdirSync(path.join(dir, "code-map"), { recursive: true });
    extract(repo, commit, dir);
    const [base, head] = await Promise.all([sideOf(path.join(dir, "architecture")), sideOf(path.join(repo, "architecture"))]);
    return { diff: diffModels(base, head), against: `${ref} (${commit.slice(0, 9)})` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean" }, strict: { type: "boolean" } } });
  if (positionals.length !== 1) throw new Error(USAGE);
  const { diff, against } = await diffAgainst(process.cwd(), positionals[0]);
  console.log(values.json ? JSON.stringify(diff, null, 2) : diffMarkdown(diff, against));
  if (values.strict && diff.unbumped.length) process.exitCode = 1;
}

// Imported by its test, run by npm.
if (path.basename(process.argv[1] ?? "") === "diff.ts")
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });

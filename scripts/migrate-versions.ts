/**
 * Moves an architecture folder to version folders, once:
 *   features/<f>.yaml                  → features/<f>/v<major>/feature.yaml, with status: current
 *   services/<s>/api.openapi.yaml, asyncapi.yaml, <name>.proto → services/<s>/contracts/v<major>/…
 * The major comes from the file's own version (a feature's `version:`, a contract's `info.version`,
 * a proto's `package ….v<n>`), else 1. Files already in version folders are left alone, so running it
 * twice changes nothing. Usage: npm run migrate-versions [-- <architecture folder>]
 */
import fg from "fast-glob";
import { mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";

/** What one run moved, as [from, to] paths relative to the root. */
export async function migrateVersions(root: string): Promise<[string, string][]> {
  const moved: [string, string][] = [];
  const move = async (from: string, to: string, text: string) => {
    await mkdir(path.join(root, path.dirname(to)), { recursive: true });
    await writeFile(path.join(root, to), text);
    await rm(path.join(root, from));
    moved.push([from, to]);
  };

  for (const file of await fg("platforms/*/services/*/features/*.{yaml,yml}", { cwd: root })) {
    const text = await readFile(path.join(root, file), "utf8");
    const major = Number(/^version:\s*["']?(\d+)\./m.exec(text)?.[1] ?? 1);
    const dir = file.replace(/\.ya?ml$/, "");
    const out = text
      // Two folders deeper: the schema the editor reads moves two levels up.
      .replace(/^(# yaml-language-server: \$schema=)/m, "$1../../")
      .replace(/^(version:.*)$/m, (line) => (/^status:/m.test(text) ? line : `${line}\nstatus: current          # draft · current · live · deprecated · archived`));
    await move(file, `${dir}/v${major}/feature.yaml`, out);
  }

  for (const file of await fg("platforms/*/services/*/{api.openapi.yaml,api.openapi.yml,asyncapi.yaml,asyncapi.yml,*.proto}", { cwd: root })) {
    const text = await readFile(path.join(root, file), "utf8");
    const major = file.endsWith(".proto")
      ? Number(/^\s*package\s+[\w.]*\.v(\d+)\s*;/m.exec(text)?.[1] ?? 1)
      : Number(/^info:\s*\n(?:[ \t]+.*\n)*?[ \t]+version:\s*["']?(\d+)/m.exec(text)?.[1] ?? 1);
    const [, p, , s, name] = file.split("/");
    await move(file, `platforms/${p}/services/${s}/contracts/v${major}/${name}`, text);
  }
  // Feature folders left empty by an earlier partial run are tidied away; nothing else is deleted.
  for (const dir of await fg("platforms/*/services/*/features/*", { cwd: root, onlyDirectories: true }))
    if (!(await fg("**/*", { cwd: path.join(root, dir) })).length) await rmdir(path.join(root, dir));
  return moved;
}

if (process.argv[1]?.endsWith("migrate-versions.ts")) {
  const root = path.resolve(process.argv[2] ?? "architecture");
  migrateVersions(root).then((moved) => {
    for (const [from, to] of moved) console.log(`${from} → ${to}`);
    console.log(moved.length ? `\nMoved ${moved.length} file(s). Review with git status, then run npm run check.` : "Nothing to move: every file is already in a version folder.");
  });
}

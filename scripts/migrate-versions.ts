/**
 * Moves an architecture folder to version folders and explicit loading, once:
 *   features/<f>.yaml                → features/<f>/v<major>/feature.yaml
 *   resources/<r>.yaml               → resources/<r>/v<major>/resource.yaml   (platform and service level)
 *   <libraries folder>/<l>/…         → <l>/v<major>/{library.yaml, functions/…, *.contract.yaml}
 *   clients/<c>.yaml                 → clients/<c>/v<major>/client.yaml
 *   services/<s>/{api.openapi.yaml, asyncapi.yaml, <name>.proto} → services/<s>/contracts/v<major>/…
 * Then every version file gets status: live (status: current becomes live), and each parent lists what it
 * loads: service.yaml features/resources/libraries, platform.yaml resources/libraries, registry.yaml
 * clients/libraries. The line listed is the one that said current, else the newest one not archived.
 * The major comes from the file's own version, else 1. Files already in version folders are left alone, so
 * running it twice changes nothing. Usage: npm run migrate-versions [-- <architecture folder>]
 */
import fg from "fast-glob";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { append, parsed } from "./scaffold/yaml";

const STATUS_COMMENT = "# draft · live · deprecated · archived; the default line is named by the parent file";
const majorOf = (text: string) => Number(/^version:\s*["']?(\d+)\./m.exec(text)?.[1] ?? 1);
/** The editor's schema path, `depth` folders deeper. */
const deeper = (text: string, depth: number) => text.replace(/^(# yaml-language-server: \$schema=)/m, `$1${"../".repeat(depth)}`);

/** What one run moved or changed, as [from, to] paths relative to the root (from === to for an edit in place). */
export async function migrateVersions(root: string): Promise<[string, string][]> {
  const moved: [string, string][] = [];
  const write = async (rel: string, text: string) => {
    await mkdir(path.join(root, path.dirname(rel)), { recursive: true });
    await writeFile(path.join(root, rel), text);
  };
  const move = async (from: string, to: string, text: string) => {
    await write(to, text);
    await rm(path.join(root, from));
    moved.push([from, to]);
  };
  const glob = (pattern: string, onlyDirectories = false) => fg(pattern, { cwd: root, onlyDirectories });

  // 1. Single files of versioned kinds move into <id>/v<major>/<kind>.yaml, two folders deeper.
  const flat: [string, string][] = [
    ["platforms/*/services/*/features/*.{yaml,yml}", "feature"],
    ["platforms/*/resources/*.{yaml,yml}", "resource"],
    ["platforms/*/services/*/resources/*.{yaml,yml}", "resource"],
    ["clients/*.{yaml,yml}", "client"],
  ];
  for (const [pattern, kind] of flat)
    for (const file of await glob(pattern)) {
      const text = await readFile(path.join(root, file), "utf8");
      await move(file, `${file.replace(/\.ya?ml$/, "")}/v${majorOf(text)}/${kind}.yaml`, deeper(text, 2));
    }

  // 2. A library folder's files move into <l>/v<major>/, one folder deeper.
  for (const lib of await glob("{libraries/*,platforms/*/libraries/*,platforms/*/services/*/libraries/*}", true)) {
    const own = path.join(root, lib, "library.yaml");
    if (!existsSync(own)) continue; // already in line folders
    const major = majorOf(await readFile(own, "utf8"));
    for (const file of await glob(`${lib}/{library.yaml,*.contract.yaml,functions/*.{yaml,yml}}`)) {
      const text = await readFile(path.join(root, file), "utf8");
      await move(file, `${lib}/v${major}/${file.slice(lib.length + 1)}`, deeper(text, 1));
    }
    if (existsSync(path.join(root, lib, "functions"))) await rmdir(path.join(root, lib, "functions")).catch(() => {});
  }

  // 3. Contracts move into contracts/v<major>/.
  for (const file of await glob("platforms/*/services/*/{api.openapi.yaml,api.openapi.yml,asyncapi.yaml,asyncapi.yml,*.proto}")) {
    const text = await readFile(path.join(root, file), "utf8");
    const major = file.endsWith(".proto")
      ? Number(/^\s*package\s+[\w.]*\.v(\d+)\s*;/m.exec(text)?.[1] ?? 1)
      : Number(/^info:\s*\n(?:[ \t]+.*\n)*?[ \t]+version:\s*["']?(\d+)/m.exec(text)?.[1] ?? 1);
    const [, p, , s, name] = file.split("/");
    await move(file, `platforms/${p}/services/${s}/contracts/v${major}/${name}`, text);
  }

  // 4. Every version file says status: live (or keeps draft, deprecated, archived); remember which said current.
  const wasCurrent = new Set<string>(); // the entity folder of a line that said current, with its line
  const versionFiles = await glob("{platforms/*/services/*/features/*/v*/feature.yaml,platforms/*/resources/*/v*/resource.yaml,platforms/*/services/*/resources/*/v*/resource.yaml,libraries/*/v*/library.yaml,platforms/*/libraries/*/v*/library.yaml,platforms/*/services/*/libraries/*/v*/library.yaml,clients/*/v*/client.yaml}");
  for (const file of versionFiles) {
    const text = await readFile(path.join(root, file), "utf8");
    let out = text;
    if (/^status:\s*current\b/m.test(text)) {
      wasCurrent.add(path.dirname(file));
      out = text.replace(/^status:[ \t]*current[^\n]*/m, `status: live          ${STATUS_COMMENT}`);
    } else if (!/^status:/m.test(text)) out = text.replace(/^(version:.*)$/m, `$1\nstatus: live          ${STATUS_COMMENT}`);
    if (out !== text) {
      await write(file, out);
      moved.push([file, file]);
    }
  }

  // 5. Each parent lists what it loads.
  const lines = new Map<string, { dir: string; n: number; status: string }[]>(); // entity folder → its lines
  for (const file of versionFiles) {
    const dir = path.dirname(file);
    const home = path.dirname(dir);
    const status = /^status:\s*([a-z]+)/m.exec(await readFile(path.join(root, file), "utf8"))?.[1] ?? "live";
    lines.set(home, [...(lines.get(home) ?? []), { dir, n: Number(path.basename(dir).slice(1)), status }].sort((a, b) => a.n - b.n));
  }
  const parentOf = (home: string): [string, string] => {
    const p = home.split("/");
    if (p[0] === "clients") return ["registry.yaml", "clients"];
    if (p[0] === "libraries") return ["registry.yaml", "libraries"];
    if (p[2] === "services") return [`platforms/${p[1]}/services/${p[3]}/service.yaml`, p[4]];
    return [`platforms/${p[1]}/platform.yaml`, p[2]];
  };
  const edits = new Map<string, string>(); // parent file → its new text
  for (const [home, list] of [...lines].sort(([a], [b]) => a.localeCompare(b))) {
    const [parent, key] = parentOf(home);
    const id = path.basename(home);
    const pick = list.find((l) => wasCurrent.has(l.dir)) ?? [...list].reverse().find((l) => l.status !== "archived" && l.status !== "draft") ?? list[list.length - 1];
    let text = edits.get(parent) ?? (existsSync(path.join(root, parent)) ? await readFile(path.join(root, parent), "utf8") : "# yaml-language-server: $schema=../schema/registry.schema.json\napiVersion: registry/v1\nkind: registry\n");
    if (parsed(text)[key]?.[id] !== undefined) continue;
    text = append(text, [key], id, `v${pick.n}`);
    edits.set(parent, text);
  }
  for (const [parent, text] of edits) {
    await write(parent, text);
    moved.push([parent, parent]);
  }

  // Folders left empty by an earlier partial run are tidied away; nothing else is deleted.
  for (const dir of await glob("platforms/*/services/*/features/*", true))
    if (!(await fg("**/*", { cwd: path.join(root, dir) })).length) await rmdir(path.join(root, dir));
  return moved;
}

if (process.argv[1]?.endsWith("migrate-versions.ts")) {
  const root = path.resolve(process.argv[2] ?? "architecture");
  migrateVersions(root).then((moved) => {
    for (const [from, to] of moved) console.log(from === to ? `${from} (changed)` : `${from} → ${to}`);
    console.log(moved.length ? `\nChanged ${moved.length} file(s). Review with git status, then run npm run check.` : "Nothing to change: every file is already in a version folder and listed by its parent.");
  });
}

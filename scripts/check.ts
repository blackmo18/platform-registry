import path from "node:path";
import { ArchitectureLoader, formatDiagnostic } from "../src/core/model/load";
import { mapPath } from "../src/core/code-search";
import { mapDirOf, staleMaps } from "./code/map";

/** `npm run check`: validates every architecture file and reference. Exits 1 on any error. */
async function main() {
  const root = path.resolve(process.argv[2] ?? "architecture");
  const { model, stats } = await new ArchitectureLoader(root).load();
  const errors = model.diagnostics.filter((d) => d.severity === "error");
  const warnings = model.diagnostics.filter((d) => d.severity === "warning");
  const rel = path.relative(process.cwd(), root) || ".";
  for (const d of model.diagnostics) console.log(formatDiagnostic(d, rel));
  // The reference files are generated: one that no longer matches would send a search to the wrong place.
  const maps = path.relative(process.cwd(), mapDirOf(root)) || ".";
  const stale = errors.length ? [] : staleMaps(model, mapDirOf(root));
  for (const s of stale) console.log(`${maps}/${mapPath(s)}:1:1 warning: The reference file does not match the YAML.\n    Write it again: npm run -s code -- index ${s}`);
  const count = (k: string) => Object.values(model.entities).filter((e) => e.kind === k).length;
  console.log(
    `\n${stats.files} files · ${count("platform")} platforms · ${count("service")} services · ${count("feature")} features · ${count("function")} functions · ` +
      `${errors.length} error(s), ${warnings.length + stale.length} warning(s)`,
  );
  process.exit(errors.length ? 1 : 0);
}
main();

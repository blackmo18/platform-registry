import path from "node:path";
import { ArchitectureLoader, formatDiagnostic } from "../src/core/model/load";

/** `npm run check`: validates every architecture file and reference. Exits 1 on any error. */
async function main() {
  const root = path.resolve(process.argv[2] ?? "architecture");
  const { model, stats } = await new ArchitectureLoader(root).load();
  const errors = model.diagnostics.filter((d) => d.severity === "error");
  const warnings = model.diagnostics.filter((d) => d.severity === "warning");
  const rel = path.relative(process.cwd(), root) || ".";
  for (const d of model.diagnostics) console.log(formatDiagnostic(d, rel));
  const count = (k: string) => Object.values(model.entities).filter((e) => e.kind === k).length;
  console.log(
    `\n${stats.files} files · ${count("platform")} platforms · ${count("service")} services · ${count("feature")} features · ${count("function")} functions · ` +
      `${errors.length} error(s), ${warnings.length} warning(s)`,
  );
  process.exit(errors.length ? 1 : 0);
}
main();

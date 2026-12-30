import path from "node:path";
import { ArchitectureLoader, formatDiagnostic } from "../src/core/model/load";
import { checkLayouts } from "../src/server/layout-files";

/** `npm run check`: validates every architecture file and reference, and the saved layouts next to them. Exits 1 on any error. */
async function main() {
  const root = path.resolve(process.argv[2] ?? "architecture");
  const { model, stats } = await new ArchitectureLoader(root).load();
  const layouts = path.join(path.dirname(root), "layouts");
  const stale = await checkLayouts(layouts, model);
  const errors = model.diagnostics.filter((d) => d.severity === "error");
  const warnings = [...model.diagnostics.filter((d) => d.severity === "warning"), ...stale];
  const rel = path.relative(process.cwd(), root) || ".";
  for (const d of model.diagnostics) console.log(formatDiagnostic(d, rel));
  for (const d of stale) console.log(formatDiagnostic(d, path.relative(process.cwd(), layouts)));
  const count = (k: string) => Object.values(model.entities).filter((e) => e.kind === k).length;
  console.log(
    `\n${stats.files} files · ${count("platform")} platforms · ${count("service")} services · ${count("feature")} features · ${count("function")} functions · ` +
      `${errors.length} error(s), ${warnings.length} warning(s)`,
  );
  process.exit(errors.length ? 1 : 0);
}
main();

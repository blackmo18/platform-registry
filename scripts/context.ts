import path from "node:path";
import { parseArgs } from "node:util";
import { briefMarkdown, featureBrief } from "../src/core/context";
import { ArchitectureLoader } from "../src/core/model/load";

/**
 * `npm run context -- <feature address> [--json]`: prints a feature as one brief (entry, process, side effects,
 * callers), with what to check and the gaps a reviewer should resolve. Changes nothing.
 */
const USAGE = "Usage: npm run context -- <platform>/<service>/<feature> [--json]";

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean" } } });
  const [address] = positionals;
  if (!address || positionals.length > 1) throw new Error(USAGE);
  const { model } = await new ArchitectureLoader(path.resolve("architecture")).load();
  const brief = featureBrief(model, address);
  console.log(values.json ? JSON.stringify(brief, null, 2) : briefMarkdown(brief));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

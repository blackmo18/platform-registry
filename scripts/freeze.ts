import path from "node:path";
import { parseArgs } from "node:util";
import { freeze } from "./scaffold/export";

/**
 * `npm run freeze -- <function address> [--dry-run]`: marks a function final as it is now, or accepts a
 * change to a final one. Writes `final: { since, fingerprint }`; nothing else in the file changes.
 */
const USAGE = "Usage: npm run freeze -- <platform>/<service>/fn/<id> [--dry-run]";

function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { "dry-run": { type: "boolean" } } });
  const [fn] = positionals;
  if (!fn || positionals.length > 1) throw new Error(USAGE);
  const dry = values["dry-run"];
  for (const c of freeze({ function: fn, root: path.resolve("architecture"), dryRun: dry })) console.log(`${dry ? "Would have updated" : "Updated"} architecture/${c.path}`);
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

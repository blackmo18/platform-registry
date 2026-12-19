/**
 * Versions of features and contracts.
 *   npm run versions -- school/roster/enroll --major              start v<n+1> as a draft copy of the current line
 *   npm run versions -- school/roster/enroll@v2 --status current  make a line current (the old current one becomes live)
 *   npm run versions -- school/roster/enroll@v1 --status deprecated
 *   npm run versions -- school/roster --contract                  start contracts/v<n+1>/ as a copy of the newest line
 * Copy first, commit, then change the copy: the pull request then shows the change as a diff.
 */
import path from "node:path";
import { parseArgs } from "node:util";
import { version } from "./scaffold/version";

const USAGE = "Usage: npm run versions -- <feature address>[@v<n>] (--major | --status <status>) | <service address> --contract  [--dry-run]";

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { major: { type: "boolean" }, contract: { type: "boolean" }, status: { type: "string" }, "dry-run": { type: "boolean" } },
  });
  if (positionals.length !== 1) throw new Error(USAGE);
  const dry = values["dry-run"];
  const changes = version({ root: path.resolve("architecture"), address: positionals[0], major: values.major, contract: values.contract, status: values.status, dryRun: dry });
  for (const c of changes) console.log(`${dry ? "Would have " : ""}${dry ? c.action : c.action[0].toUpperCase() + c.action.slice(1)} architecture/${c.path}`);
  if (!dry) console.log(values.status ? "Then run: npm run check" : "Commit the copy as it is, then make your change in a second commit, so the pull request shows it as a diff. Then run: npm run check");
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

import path from "node:path";
import { parseArgs } from "node:util";
import { exportGroup } from "./scaffold/export";

/**
 * `npm run export -- <platform>/<service>/<feature> <group-id> [--dry-run]`: copies a group marked
 * `final: true` into a new private function of the same service, with the group's id, and freezes it.
 * The feature is not changed. Once they match, the group shows it can be replaced by a call to it.
 */
const USAGE = "Usage: npm run export -- <platform>/<service>/<feature> <group-id> [--dry-run]";

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { "dry-run": { type: "boolean" } } });
  const [feature, group] = positionals;
  if (!feature || !group || positionals.length > 2) throw new Error(USAGE);
  const dry = values["dry-run"];
  const changes = await exportGroup({ feature, group, root: path.resolve("architecture"), dryRun: dry });
  for (const c of changes) console.log(`${dry ? "Would have " : ""}${dry ? c.action : c.action[0].toUpperCase() + c.action.slice(1)} ${path.join("architecture", c.path)}`);
  if (!dry) console.log("The feature is unchanged. Its group now shows it can be replaced by a call to this function; swap it when you choose. Then run: npm run check");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

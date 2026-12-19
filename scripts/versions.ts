/**
 * Versions of features, resources, libraries, clients and contracts.
 *   npm run versions -- school/roster/enroll --major              start v<n+1> as a draft copy of the default line
 *   npm run versions -- school/res/roster-db --major              the same for a resource (lib/<l>, client/<c> too)
 *   npm run versions -- school/roster/enroll@v2 --default         make a line the one its parent loads: rewrites
 *     the entry in service.yaml, platform.yaml or registry.yaml. References that name it without @v<n>
 *     move with it: the command lists them and stops, unless --yes (let them move) or --pin (keep them
 *     on the old line by adding @v<old>).
 *   npm run versions -- school/roster/enroll@v1 --status deprecated   (draft, live, deprecated or archived)
 *   npm run versions -- school/roster --contract                  start contracts/v<n+1>/ as a copy of the newest line
 * Copy first, commit, then change the copy: the pull request then shows the change as a diff.
 */
import path from "node:path";
import { parseArgs } from "node:util";
import { versionOf, withoutVersion } from "../src/core/address";
import { movingCalls, version } from "./scaffold/version";

const USAGE = "Usage: npm run versions -- <address>[@v<n>] (--major | --default [--yes | --pin] | --status <status>) | <service address> --contract  [--dry-run]";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { major: { type: "boolean" }, default: { type: "boolean" }, contract: { type: "boolean" }, status: { type: "string" }, yes: { type: "boolean" }, pin: { type: "boolean" }, "dry-run": { type: "boolean" } },
  });
  if (positionals.length !== 1) throw new Error(USAGE);
  const dry = values["dry-run"];
  const root = path.resolve("architecture");
  if (values.yes && values.pin) throw new Error("Give --yes or --pin, not both.");
  // Making another line the default moves every reference without @v<n>: say which, first.
  let pin;
  if (values.default && versionOf(positionals[0]) !== null) {
    const { from, calls } = await movingCalls(root, positionals[0]);
    if (calls.length && !values.yes && !values.pin) {
      const list = calls.map((c) => `  architecture/${c.file}:${c.line}  ${c.from}, ${c.step === "uses" ? "uses" : `step ${c.step}`}: ${c.ref}`).join("\n");
      throw new Error(
        `${calls.length} reference(s) name ${withoutVersion(positionals[0])} without a version, so they move from v${from} to ${positionals[0].split("@")[1]}:\n${list}\n` +
          `Run again with --yes to let them move, or --pin to keep them on v${from} (adds @v${from} to each).`,
      );
    }
    if (values.pin) pin = calls;
    if (calls.length && values.yes) console.log(`${calls.length} reference(s) now reach ${positionals[0].split("@")[1]}: ${calls.map((c) => `${c.from} (${c.step})`).join(", ")}.`);
  }
  const changes = version({ root, address: positionals[0], major: values.major, contract: values.contract, makeDefault: values.default, status: values.status, pin, dryRun: dry });
  for (const c of changes) console.log(`${dry ? "Would have " : ""}${dry ? c.action : c.action[0].toUpperCase() + c.action.slice(1)} architecture/${c.path}`);
  if (!dry) console.log(values.status || values.default ? "Then run: npm run check" : "Commit the copy as it is, then make your change in a second commit, so the pull request shows it as a diff. Then run: npm run check");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

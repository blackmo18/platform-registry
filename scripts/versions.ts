/**
 * Versions of features, resources, libraries, clients and contracts.
 *   npm run versions -- school/roster/enroll --major              start v<n+1> as a draft copy of the default line
 *   npm run versions -- school/res/roster-db --major              the same for a resource (lib/<l>, client/<c> too)
 *   npm run versions -- school/roster/enroll@v2 --default         make a line the one its parent loads: rewrites
 *     the entry in service.yaml, platform.yaml or registry.yaml. References that name it without @v<n>
 *     move with it: the command lists them and stops, unless --yes (let them move) or --pin (keep them
 *     on the old line by adding @v<old>).
 *   npm run versions -- school/roster/enroll@v3 --replace         only the process changed (same entry, same contract
 *     line): v3 becomes live and the default, and the old default line is archived, in one step. References
 *     pinned to the old line (@v<old>) are listed first; --yes unpins them so they reach the new line.
 *   npm run versions -- school/roster/enroll --release            the v0 line is ready: it becomes v1 at 1.0.0 (folder,
 *     version, the parent's entry, references pinned to @v0 and code links), and a draft goes live.
 *   npm run versions -- school/roster --contract --release        the same for contracts/v0/ and the features that name it
 *   npm run versions -- school/roster/enroll@v1 --status deprecated   (draft, live, deprecated or archived)
 *     With --repo <checkout>, going live (or --replace) is refused while a code link of the feature isn't built.
 *   npm run versions -- school/roster --contract                  start contracts/v<n+1>/ as a copy of the newest line
 * Copy first, commit, then change the copy: the pull request then shows the change as a diff.
 */
import path from "node:path";
import { parseArgs } from "node:util";
import { versionOf, withoutVersion } from "../src/core/address";
import { unbuilt } from "./code/ship";
import { movingCalls, pinnedCalls, version } from "./scaffold/version";

const USAGE = "Usage: npm run versions -- <address>[@v<n>] (--major | --default [--yes | --pin] | --replace [--yes] | --release | --status <status>) [--repo <checkout>] | <service address> --contract [--release]  [--dry-run]";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { major: { type: "boolean" }, default: { type: "boolean" }, replace: { type: "boolean" }, release: { type: "boolean" }, contract: { type: "boolean" }, status: { type: "string" }, yes: { type: "boolean" }, pin: { type: "boolean" }, repo: { type: "string" }, "dry-run": { type: "boolean" } },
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
  // Replacing archives the old line: a reference pinned to it would reach a line that is no longer served.
  let unpin;
  if (values.replace) {
    if (values.pin) throw new Error("--replace archives the old line, so nothing can stay pinned to it: give --yes to move those references to the new line.");
    const { from } = await movingCalls(root, positionals[0]);
    const pinned = from === null || versionOf(positionals[0]) === null ? [] : await pinnedCalls(root, withoutVersion(positionals[0]), from);
    if (pinned.length && !values.yes) {
      const list = pinned.map((c) => `  architecture/${c.file}:${c.line}  ${c.from}, ${c.step === "uses" ? "uses" : `step ${c.step}`}: ${c.ref}`).join("\n");
      throw new Error(`${pinned.length} reference(s) are pinned to v${from}, which --replace archives:\n${list}\nRun again with --yes to move them to ${positionals[0].split("@")[1]} (takes @v${from} off each).`);
    }
    if (pinned.length) unpin = pinned;
  }
  // A design goes live once its code is there.
  if (values.status === "live" || values.replace || (values.release && !values.contract)) {
    const { missing, unsure, links } = await unbuilt(root, positionals[0], values.repo);
    if (missing.length) throw new Error(`${missing.length} of ${links} code link(s) of ${positionals[0]} are not built, so it can't go live:\n${missing.map((x) => `  ${x}`).join("\n")}\nBuild them, or correct the links with npm run -s code -- set.`);
    if (unsure.length) console.log(`Warning: ${unsure.length} code link(s) may not be built. Look at them before this is served:\n${unsure.map((x) => `  ${x}`).join("\n")}`);
    if (links && !values.repo) console.log(`Not checked: whether its ${links} code link(s) are built. Add --repo <checkout> to check.`);
  }
  const repin = values.release && !values.contract ? await pinnedCalls(root, withoutVersion(positionals[0]), 0) : undefined;
  const changes = version({ root, address: positionals[0], major: values.major, contract: values.contract, makeDefault: values.default, replace: values.replace, release: values.release, repin, status: values.status, pin, unpin, dryRun: dry });
  for (const c of changes) console.log(`${dry ? "Would have " : ""}${dry ? c.action : c.action[0].toUpperCase() + c.action.slice(1)} ${path.join("architecture", c.path)}`);
  if (!dry && values.major && changes[0]?.path.endsWith("/feature.yaml")) {
    const copy = changes[0].path.split("/").at(-2);
    console.log(
      `${copy} is a draft on the same contract line as the default line. If callers will see no change (only the process changes), keep it there: ` +
        `when it ships, npm run versions -- ${withoutVersion(positionals[0])}@${copy} --replace makes it the default and archives the old line, and the contract stays as it is. ` +
        `A change callers see needs its own operation in a new contract line first: npm run versions -- <platform>/<service> --contract.`,
    );
  }
  if (!dry) console.log(values.status || values.default || values.replace || values.release ? "Then run: npm run check" : "Commit the copy as it is, then make your change in a second commit, so the pull request shows it as a diff. Then run: npm run check");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

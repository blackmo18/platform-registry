import path from "node:path";
import { parseArgs } from "node:util";
import { ENTRY_USAGE, scaffold } from "./scaffold";

/**
 * `npm run new -- <kind> <address>`: creates an entity file from a template, in the right folder,
 * with the editor schema header. Examples:
 *   npm run new -- platform billing
 *   npm run new -- service school/roster
 *   npm run new -- feature school/roster/enroll
 *   npm run new -- function school/roster/fn/map-enrollment
 *   npm run new -- function lib/shared/validate-uuid
 *   npm run new -- resource school/res/roster-db     (or: resource school/roster-db)
 *   npm run new -- library lib/shared                (global: any platform may use it)
 *   npm run new -- library school/lib/rules          (platform: school's services only)
 *   npm run new -- library school/roster/lib/rules   (service: roster's features only)
 *   npm run new -- function school/roster/lib/rules/check-age
 *   npm run new -- resource school/roster/res/cache  (service: roster's features only)
 *   npm run new -- client client/web
 *   npm run new -- asyncapi school/roster            (message contract: school/roster/asyncapi.yaml)
 *   npm run new -- proto school/schools/school-lookup (gRPC contract: school/schools/school-lookup.proto)
 *
 * A feature can be created with the way it starts, and its contract, in one go:
 *   npm run new -- feature school/roster/enroll --entry http:post [--path /schools/{id}/students]
 *   npm run new -- feature school/roster/archive --entry grpc
 *   npm run new -- feature school/roster/purge --entry cron:"0 3 * * *"     (or every:15m)
 *   npm run new -- feature school/roster/import --entry queue:sqs
 *   npm run new -- feature school/roster/audit --entry topic:kafka [--from <p>/<s>/ev/<channel>]
 *   npm run new -- feature school/roster/paid --entry webhook --from Stripe
 *   npm run new -- feature school/roster/find-student --entry fn             (no endpoint: a function its own service calls)
 *
 *   --create-parent   also create the platform and service (or library) when they are missing
 *   --draft           features only: a design that isn't built yet (status: draft, drawn with a DRAFT tag)
 *   --dry-run         list what would change, and change nothing
 */
const USAGE =
  "Usage: npm run new -- <platform|service|feature|function|library|resource|client|asyncapi|proto> <address>\n" +
  `       npm run new -- feature <platform>/<service>/<feature> --entry <${ENTRY_USAGE}>\n` +
  "Options: --draft  --create-parent  --path <route>  --from <sender or channel>  --dry-run";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { entry: { type: "string" }, "create-parent": { type: "boolean" }, path: { type: "string" }, from: { type: "string" }, draft: { type: "boolean" }, "dry-run": { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return console.log(USAGE);
  const [kind, address] = positionals;
  if (!kind || !address || positionals.length > 2) throw new Error(USAGE);
  const changes = await scaffold({
    kind, address, root: path.resolve("architecture"),
    entry: values.entry, createParent: values["create-parent"], path: values.path, from: values.from, draft: values.draft, dryRun: values["dry-run"],
  });
  const dry = values["dry-run"];
  for (const c of changes) console.log(`${dry ? "Would have " : ""}${dry ? c.action : c.action[0].toUpperCase() + c.action.slice(1)} architecture/${c.path}`);
  if (!dry) console.log("Fill in the TODOs and placeholder fields, then run: npm run check");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

import path from "node:path";
import { parseArgs } from "node:util";
import { briefMarkdown, featureBrief } from "../src/core/context";
import { kindOf } from "../src/core/address";
import { contextOf } from "../src/core/landscape";
import { ArchitectureLoader } from "../src/core/model/load";

/**
 * What to read before working on something. Changes nothing.
 *   npm run context                                     every platform, service and client, and what crosses platforms
 *   npm run context -- <platform>[/<service>]           features, resources, callers and events, by service
 *   npm run context -- <platform>/<service>/<feature>   one brief: entry, process, side effects, callers, what to
 *                                                       check and the gaps a reviewer should resolve
 */
const USAGE = "Usage: npm run context [-- <platform>[/<service>[/<feature>]]] [--json]";

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean" } } });
  const [address] = positionals;
  if (positionals.length > 1) throw new Error(USAGE);
  const { model } = await new ArchitectureLoader(path.resolve("architecture")).load();
  const kind = address ? kindOf(address) : null;
  if (!address || kind === "platform" || kind === "service") {
    const c = contextOf(model, address ?? null);
    console.log(values.json ? JSON.stringify(c.data, null, 2) : c.markdown);
    return;
  }
  const brief = featureBrief(model, address);
  console.log(values.json ? JSON.stringify(brief, null, 2) : briefMarkdown(brief));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

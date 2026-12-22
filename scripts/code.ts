import { readFileSync } from "node:fs";
import path from "node:path";
import { run } from "./code/run";

/**
 * `npm run -s code -- <command>`: from a step to its file and back, by plain matching. No model is asked and
 * nothing goes over the network. Run it with no command for the list; docs/using-as-context.md says when to
 * use which.
 */
run(process.argv.slice(2), { root: path.resolve("architecture"), out: (l) => console.log(l), stdin: () => readFileSync(0, "utf8") })
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  });

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withReference } from "./reference";

/** `npm run docs`: rewrites the generated reference in docs/architecture-dsl.md from the schemas. */
const file = path.resolve("docs/architecture-dsl.md");
const before = readFileSync(file, "utf8");
const after = withReference(before);
if (after === before) console.log("docs/architecture-dsl.md is up to date");
else {
  writeFileSync(file, after);
  console.log("docs/architecture-dsl.md updated");
}

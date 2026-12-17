import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { SCHEMAS } from "../src/core/model/schemas";

/** `npm run schema`: writes schema/<kind>.schema.json from the Zod schemas, for editor autocomplete. */
const out = path.resolve("schema");
mkdirSync(out, { recursive: true });
for (const [kind, schema] of Object.entries(SCHEMAS)) {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12", unrepresentable: "any", io: "input" });
  writeFileSync(path.join(out, `${kind}.schema.json`), `${JSON.stringify({ title: `Platform Registry ${kind}`, ...json }, null, 2)}\n`);
  console.log(`schema/${kind}.schema.json`);
}

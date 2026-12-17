import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ID_PATTERN, expectedFile, kindOf, type Address } from "../src/core/address";
import { API_VERSION } from "../src/core/model/schemas";

/**
 * `npm run new -- <kind> <address>`: creates an entity file from a template, in the right folder,
 * with the editor schema header. Examples:
 *   npm run new -- platform billing
 *   npm run new -- service school/roster
 *   npm run new -- feature school/roster/enroll
 *   npm run new -- function school/roster/fn/map-enrollment
 *   npm run new -- function lib/shared/validate-uuid
 *   npm run new -- resource school/res/roster-db     (or: resource school/roster-db)
 *   npm run new -- library lib/shared
 *   npm run new -- client client/web
 */
const ROOT = path.resolve("architecture");

function normalise(kind: string, a: string): Address {
  const p = a.split("/");
  if (kind === "resource" && p.length === 2 && p[1] !== "res") return `${p[0]}/res/${p[1]}`;
  if (kind === "library" && p[0] !== "lib") return `lib/${a}`;
  if (kind === "client" && p[0] !== "client") return `client/${a}`;
  return a;
}

const title = (id: string) => id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

function body(kind: string, id: string): string {
  const head = `apiVersion: ${API_VERSION}\nkind: ${kind}\nid: ${id}\nversion: 0.1.0\nname: ${title(id)}\n`;
  switch (kind) {
    case "platform": return `${head}owner: TODO team\ndescription: What this platform is for.\n`;
    case "service": return `${head}facing: internal\nowner: TODO team\nruntime: TODO\ndescription: What this service does.\nuses: []\n`;
    case "feature":
      return `${head}summary: What this feature does.\napi: TODO-operationId   # an operationId in ../api.openapi.yaml (or use trigger: { event: ... })\nsteps:\n  - id: validate-input\n    kind: validation\n    label: Validate input\n    does: Checks the request.\n`;
    case "function":
      return `${head}type: util\nvisibility: public\nessential: false\ndescription: What this function does.\nsignature:\n  input:\n    - { name: value, type: string }\n  output:\n    - { name: ok, type: boolean }\n`;
    case "library": return `${head}module: "@example/${id}"\nowner: TODO team\ndescription: What this library holds.\n`;
    case "resource": return `${head}type: database\ndetail: TODO\nowner: TODO team\n`;
    case "client": return `${head}detail: TODO\nuses:\n  - to: TODO-platform/TODO-service\n    how: HTTPS\n`;
    default: throw new Error(`Unknown kind "${kind}"`);
  }
}

function main() {
  const [kind, raw] = process.argv.slice(2);
  if (!kind || !raw) {
    console.error("Usage: npm run new -- <platform|service|feature|function|library|resource|client> <address>");
    process.exit(1);
  }
  const address = normalise(kind, raw);
  if (kindOf(address) !== kind) {
    console.error(`"${raw}" is not a ${kind} address (it reads as ${kindOf(address) ?? "nothing"}). See the examples at the top of scripts/new.ts.`);
    process.exit(1);
  }
  const id = address.split("/").pop()!;
  if (!ID_PATTERN.test(id)) {
    console.error(`"${id}" is not a valid id: use lower-case letters, digits and single dashes.`);
    process.exit(1);
  }
  const rel = expectedFile(address)!;
  const file = path.join(ROOT, rel);
  if (existsSync(file)) {
    console.error(`architecture/${rel} already exists.`);
    process.exit(1);
  }
  const schema = path.relative(path.dirname(file), path.resolve("schema", `${kind}.schema.json`));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `# yaml-language-server: $schema=${schema}\n${body(kind, id)}`);
  console.log(`Created architecture/${rel}\nFill in the TODOs, then run: npm run check`);
}
main();

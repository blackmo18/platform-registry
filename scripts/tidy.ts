import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import { tidyArms } from "../src/core/tidy";

/**
 * `npm run tidy [-- --check] [paths…]`: writes every `next: when` arm with `->`, so files read the same.
 * `then` is accepted when you type; this makes the files uniform. `--check` changes nothing and exits 1
 * when an arm would change (for CI). Running it twice changes nothing the second time.
 */
async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const roots = args.filter((a) => a !== "--check");
  const files = (await fg(roots.length ? roots.map((r) => (r.endsWith(".yaml") ? r : `${r.replace(/\/$/, "")}/**/*.yaml`)) : ["architecture/**/*.yaml"], { dot: false })).sort();
  let total = 0;
  for (const file of files) {
    const text = await readFile(file, "utf8");
    if (!/\bthen\b/.test(text)) continue;
    const { text: out, changed } = tidyArms(text);
    if (!changed) continue;
    total += changed;
    console.log(`${path.relative(process.cwd(), file)}: ${changed} arm(s) ${check ? "would be" : ""} rewritten with ->`.replace("  ", " "));
    if (!check) await writeFile(file, out);
  }
  console.log(total ? `${total} arm(s) ${check ? "use then: run npm run tidy" : "rewritten"}.` : "Every arm already uses ->.");
  process.exit(check && total ? 1 : 0);
}
main();

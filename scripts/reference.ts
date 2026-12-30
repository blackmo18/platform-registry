import { z } from "zod";
import { candidates, expectedFile, kindOf, RESERVED_IDS } from "../src/core/address";
import { BROKER_LABEL, BROKERS, FROM_ASYNCAPI } from "../src/core/brokers";
import { ENTRY_KINDS, EntrySchema } from "../src/core/entry";
import { TARGETS } from "../src/core/model/link";
import { PATTERNS, STYLES } from "../src/core/patterns";
import { API_VERSION, SCHEMAS, STEP_KINDS } from "../src/core/model/schemas";

/**
 * The generated half of docs/architecture-dsl.md: every key of every file kind, and every allowed
 * value, read from the same Zod schemas and constants that `npm run check` enforces. Deterministic,
 * so tests/unit/docs.test.ts can fail when the guide and the code drift apart.
 */

type Json = {
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  pattern?: string;
  minimum?: number;
  minLength?: number;
  minItems?: number;
  description?: string;
  properties?: Record<string, Json>;
  required?: string[];
  items?: Json;
  anyOf?: Json[];
};

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const code = (s: unknown) => `\`${String(s)}\``;

function typeOf(j: Json): { type: string; allowed: string } {
  if (j.const !== undefined) return { type: "literal", allowed: code(j.const) };
  if (j.enum) return { type: "one of", allowed: j.enum.map(code).join(", ") };
  // Text or a list of names: neither has keys to list below.
  if (j.anyOf?.every((v) => !v.enum && !v.anyOf && (v.type === "string" || (v.type === "array" && v.items?.type === "string"))))
    return { type: j.anyOf.map((v) => typeOf(v).type).join(" or "), allowed: "" };
  if (j.anyOf) return { type: "object", allowed: `one of ${j.anyOf.length} shapes, listed below` };
  if (j.type === "array") {
    const inner = j.items ? typeOf(j.items) : { type: "any", allowed: "" };
    return { type: `${inner.type}[]`, allowed: [inner.allowed, j.minItems ? `at least ${j.minItems}` : ""].filter(Boolean).join("; ") };
  }
  if (j.type === "string") return { type: "string", allowed: j.pattern ? `matches ${code(j.pattern)}` : "" };
  if (j.type === "integer" || j.type === "number") return { type: String(j.type), allowed: j.minimum !== undefined ? `≥ ${j.minimum}` : "" };
  if (j.type === "object") return { type: "object", allowed: "" };
  return { type: Array.isArray(j.type) ? j.type.join(" or ") : (j.type ?? "any"), allowed: "" };
}

/** One row per key, nested keys as paths (entry.schedule.cron, processes[].calls[].to). */
function rows(j: Json, prefix: string, out: string[][], seen: Map<string, string>) {
  const required = new Set(j.required ?? []);
  for (const [key, child] of Object.entries(j.properties ?? {})) {
    const path = `${prefix}${key}`;
    const { type, allowed } = typeOf(child);
    out.push([code(path), required.has(key) ? "yes" : "", type, allowed, child.description ?? (child.const !== undefined ? `Always ${child.const}` : "")]);
    expand(child, path, out, seen);
  }
}

function expand(child: Json, path: string, out: string[][], seen: Map<string, string>) {
  const item = child.type === "array" ? child.items : child;
  if (!item) return;
  const at = child.type === "array" ? `${path}[]` : path;
  const variants = item.anyOf ?? [item];
  for (const v of variants) {
    if (v.type !== "object" || !v.properties) continue;
    // A shape already listed (a group's steps are steps) is named, not repeated.
    const key = JSON.stringify(v);
    const before = seen.get(key);
    if (before) {
      out.push([code(at), "", "object", `same keys as ${code(before)}`, v.description ?? ""]);
      continue;
    }
    seen.set(key, at);
    if (variants.length > 1) out.push([code(at), "", "object", "", `**${v.description ?? "Variant"}**, with these keys:`]);
    rows(v, `${at}.`, out, seen);
  }
}

function table(head: string[], body: string[][]): string {
  return [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...body.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
}

const FILES: Record<keyof typeof SCHEMAS, string> = {
  platform: "platforms/<platform>/platform.yaml",
  service: "platforms/<platform>/services/<service>/service.yaml",
  feature: "platforms/<platform>/services/<service>/features/<feature>.yaml",
  function: "platforms/<platform>/services/<service>/functions/<fn>.yaml · <library folder>/functions/<fn>.yaml",
  library: "libraries/<lib>/library.yaml · platforms/<platform>/libraries/<lib>/library.yaml · platforms/<platform>/services/<service>/libraries/<lib>/library.yaml",
  resource: "platforms/<platform>/resources/<resource>.yaml · platforms/<platform>/services/<service>/resources/<resource>.yaml",
  client: "clients/<client>.yaml",
};

const EFFECTS: Record<string, string> = {
  publish: "sends a message or event (counted in Side effects)",
  write: "changes stored data (counted in Side effects)",
  read: "only reads (left out of Side effects)",
  call: "calls another service or feature (counted in Side effects only when written)",
};

export function buildReference(): string {
  const parts: string[] = [];

  parts.push("### Keys of each file", "", `Every file starts with \`apiVersion: ${API_VERSION}\`, its \`kind\`, \`id\`, \`version\` and \`name\`. Keys are strict: a key not listed here is an error.`);
  for (const [kind, schema] of Object.entries(SCHEMAS) as [keyof typeof SCHEMAS, z.ZodType][]) {
    const json = z.toJSONSchema(schema, { target: "draft-2020-12", unrepresentable: "any", io: "input" }) as Json;
    const out: string[][] = [];
    rows(json, "", out, new Map());
    parts.push("", `#### ${kind}`, "", `File: ${code(FILES[kind])}`, "", table(["Key", "Required", "Type", "Allowed", "Description"], out));
  }

  parts.push("", "### Entry kinds", "", "`entry:` holds exactly one of these.", "");
  const entryJson = z.toJSONSchema(EntrySchema, { unrepresentable: "any", io: "input" }) as Json;
  parts.push(table(["Key", "Example", "Description"], Object.entries(ENTRY_KINDS).map(([k, v]) => [code(k), code(v.example), entryJson.properties?.[k]?.description ?? ""])));

  parts.push("", "### Patterns", "", "`pattern:` on a step or a group. A role is a step of the group, a call of the step, or a part, which only the code has; a variant is a step on a group and a part on a step. The variants of a group may not run one after the other: a branch picks one, or the group is `parallel`. `host` is the code of the step or group itself.", "");
  parts.push(table(["use", "Problem", "On", "Roles", "Guide for the code"], Object.entries(PATTERNS).map(([k, p]) => [code(k), p.problem, p.on.join(", "),
    Object.entries(p.roles).map(([r, d]) => `${code(r)} (${d.is}${d.min ? `, ${d.min} or more` : ""}): ${d.what}`).join("; "), p.rules.map(([a, r, b]) => `${a} ${r === "uses" ? "uses or implements" : "does not depend on"} ${b}`).join("; ")])));

  parts.push("", "### Styles", "", "`style:` of a service. Each layer is a folder, linked in `code-map/` as `<service>#<layer>`.", "");
  parts.push(table(["style", "When", "Layers", "Guide for the code"], Object.entries(STYLES).map(([k, s]) => [code(k), s.when, Object.entries(s.layers).map(([l, w]) => `${code(l)}: ${w}`).join("; "), s.avoids.map(([a, b]) => `${a} does not use ${b}`).join("; ")])));

  parts.push("", "### Step kinds", "", STEP_KINDS.map(code).join(", "));

  parts.push(
    "", "### Call effects", "",
    "Write `effect:` on a call only to list something the guess leaves out, or to correct it. Left out, it is guessed from the target, and only two things are counted in Side effects: an event, queue or topic is `publish`; a database or cache is `write` when `sends` starts with INSERT, UPDATE, UPSERT, DELETE, SET, PUT, MERGE, REPLACE, HSET, LPUSH or INCR (or the step is `persistence` with no `sends`), otherwise `read`. A service or a feature of another service is none: it is not counted in Side effects. A function with steps, or a feature of the same service, runs in-process, so what its steps do is counted. A call to a group of the process is never counted; the group's own calls are. On a call to a group, `publish` or `write` means nothing comes back: the group's `out` is not added to what the calling step has.",
    "",
    "**Line labels.** The effect is also the word on a step's line to the card it uses, shown when the line is lit. The label names more than Side effects counts: the declared `effect:` if there is one; `receive` for the channel the feature is consumed from, or the queue carrying it; otherwise the guess above. Where the guess is none, a service or feature is `read` when `sends` is a lookup (starts with GET or HEAD, or a gRPC method such as `Ledger.ListBalances` whose name starts with Get, List, Find, Search, Lookup, Read, Fetch, Check, Verify, Validate, Describe, Count or Introspect), otherwise `call`; a function, or a feature of the same service, is `runs`. A step that reaches one card with two calls draws one line with both words, such as `read · write`.",
    "",
  );
  parts.push(table(["Effect", "Meaning"], Object.entries(EFFECTS).map(([k, v]) => [code(k), v])));

  parts.push("", "### Outcome values", "");
  parts.push(table(["Key", "Values"], [
    [code("ack"), `${code("on-receive")}, ${code("on-success")}, ${code("after <step-or-group-id>")}`],
    [code("retry.backoff"), "a number and a unit: `500ms`, `30s`, `15m`, `2h`, `1d`"],
    [code("overlap"), `${code("skip")}, ${code("queue")}, ${code("allow")} (schedules only)`],
    [code("dead-letter"), "a queue or topic resource"],
    [code("idempotency"), "a field of the entry's input"],
  ]));

  parts.push("", "### Brokers", "", "A queue or topic's `broker:`. AsyncAPI channels get theirs from a binding key or their server's `protocol`.", "");
  parts.push(table(["broker", "Shown as", "AsyncAPI binding or protocol"], BROKERS.map((b) => [code(b), BROKER_LABEL[b], Object.entries(FROM_ASYNCAPI).filter(([, v]) => v === b).map(([k]) => code(k)).join(", ") || (b === "webhook" ? "OpenAPI `webhooks:`" : "")])));

  parts.push("", "### Addresses", "", "Every reference is an address. The file it points at:", "");
  const samples = ["school", "school/roster", "school/roster/enroll", "school/roster/fn/map-enrollment", "school/roster/ev/roster-inbox", "school/res/roster-db", "school/roster/res/cache", "lib/shared", "lib/shared/validate-uuid", "school/lib/rules", "school/lib/rules/check-age", "school/roster/lib/rules", "school/roster/lib/rules/check-age", "client/web"];
  parts.push(table(["Address", "Kind", "Expected file"], samples.map((a) => [code(a), kindOf(a) ?? "", code(`architecture/${expectedFile(a)}`)])));
  parts.push("", "Short forms, as read inside feature `school/roster/enroll` (tried in this order; the first that exists wins):", "");
  const scope = { platform: "school", service: "roster" };
  parts.push(table(["Written", "Tried"], ["roster-db", "fn/map-enrollment", "ev/roster-inbox", "res/roster-db", "schools", "lib/shared/validate-uuid"].map((r) => [code(r), candidates(r, scope).map(code).join(" → ")])));
  parts.push("", `Reserved, so never an id: ${[...RESERVED_IDS].map(code).join(", ")}.`);

  parts.push("", "### What each reference may point at", "");
  const WHERE: Record<keyof typeof TARGETS, string> = {
    call: "`processes[].calls[].to`",
    use: "service `uses[].to`",
    clientUse: "client `uses[].to`",
    resourceRef: "resource `ref`",
    queueEvent: "resource `events[]`",
  };
  parts.push(table(["Key", "Kinds"], (Object.keys(TARGETS) as (keyof typeof TARGETS)[]).map((k) => [WHERE[k], TARGETS[k].join(", ")])));

  return parts.join("\n");
}

export const START = "<!-- generated:start (npm run docs) -->";
export const END = "<!-- generated:end -->";

/** The guide with its generated section replaced. */
export function withReference(guide: string): string {
  const a = guide.indexOf(START);
  const b = guide.indexOf(END);
  if (a < 0 || b < a) throw new Error(`docs/architecture-dsl.md needs the markers ${START} and ${END}`);
  return `${guide.slice(0, a + START.length)}\n${buildReference()}\n${guide.slice(b)}`;
}

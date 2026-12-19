import { dereference } from "@apidevtools/json-schema-ref-parser";
import { z } from "zod";
import { ID_PATTERN } from "../address";
import { parseYamlLocated } from "../model/positions";
import type { Diagnostic, Field } from "../model/types";
import { fieldRule, typeName } from "./openapi";
import type { AsyncApiContract, Channel, ContractAdapter } from "./types";

type Schema = Parameters<typeof typeName>[0] & { properties?: Record<string, Schema>; required?: string[]; description?: string };

/**
 * Only the parts of AsyncAPI 3 that the registry reads are checked, loosely: the rest of the document
 * may hold anything the specification allows.
 */
const message = z.looseObject({ name: z.string().optional(), title: z.string().optional(), payload: z.unknown().optional(), deprecated: z.boolean().optional() });
const channel = z.looseObject({
  address: z.string().nullable().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  messages: z.record(z.string(), message).optional(),
  bindings: z.record(z.string(), z.unknown()).optional(),
  servers: z.array(z.looseObject({ protocol: z.string().optional() })).optional(),
});
const doc = z.looseObject({
  asyncapi: z.string().regex(/^3\./, "must be 3.x: only AsyncAPI 3 is read"),
  servers: z.record(z.string(), z.looseObject({ protocol: z.string() })).optional(),
  channels: z.record(z.string(), channel).optional(),
  operations: z.record(z.string(), z.looseObject({ action: z.enum(["send", "receive"]), channel: z.looseObject({}) })).optional(),
});

const fieldsOf = (s: Schema | undefined): Field[] =>
  Object.entries(s?.properties ?? {}).map(([name, p]) => ({
    name,
    type: typeName(p),
    rule: fieldRule(s?.required?.includes(name), p.description),
  }));

/** Every `$ref` that is not "#/…", with the path it sits at. */
function externalRefs(node: unknown, path = ""): [string, string][] {
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([k, v]) => {
    const at = path ? `${path}.${k}` : k;
    if (k === "$ref" && typeof v === "string" && !v.startsWith("#")) return [[path, v] as [string, string]];
    return externalRefs(v, at);
  });
}

const text = (v: unknown): string | undefined =>
  typeof v === "string" || typeof v === "number" ? String(v) : v && typeof v === "object" && "const" in v ? text((v as { const: unknown }).const) : undefined;

/**
 * What the bindings already say about delivery: the SQS dead-letter queue and how many receives before it,
 * the Kafka consumer group. These are the Outcome rows a consuming feature starts from.
 */
function deliveryOf(bindings: Record<string, unknown> | undefined, ops: { bindings?: Record<string, unknown> }[]): [string, string][] {
  const rows: [string, string][] = [];
  const sqs = (bindings?.sqs as { queue?: { redrivePolicy?: { deadLetterQueue?: { name?: unknown; arn?: unknown }; maxReceiveCount?: unknown } } } | undefined)?.queue?.redrivePolicy;
  const dlq = text(sqs?.deadLetterQueue?.name) ?? text(sqs?.deadLetterQueue?.arn);
  const max = text(sqs?.maxReceiveCount);
  if (max) rows.push(["Retry", `redelivered until ${max} receives`]);
  if (dlq) rows.push(["Dead letter", dlq]);
  const group = ops.map((o) => text((o.bindings?.kafka as { groupId?: unknown } | undefined)?.groupId)).find(Boolean);
  if (group) rows.push(["Consumer group", group]);
  return rows;
}

/** Message contracts are one asyncapi.yaml (AsyncAPI 3) per service. Each channel becomes an event. */
export const asyncApiAdapter: ContractAdapter<AsyncApiContract> = {
  async parse(source, file) {
    const diagnostics: Diagnostic[] = [];
    const problem = (line: number, col: number, message: string, hint?: string, severity: Diagnostic["severity"] = "error") =>
      diagnostics.push({ severity, group: "Contracts", file, line, col, message, hint });
    const located = parseYamlLocated(source);
    for (const e of located.syntaxErrors) problem(e.line, e.col, `YAML syntax: ${e.message}`);
    if (!located.data) return { value: null, diagnostics };
    const pos = (path: string) => located.positions[path] ?? [1, 1];

    // Local references only: a contract never reaches out to other files or the network.
    const external = externalRefs(located.data);
    for (const [path, ref] of external) {
      const [l, c] = pos(path);
      problem(l, c, `$ref "${ref}" points outside this file, which is not followed.`, "Use a local reference such as #/components/messages/<Name>, and keep the schema in this file.");
    }
    if (external.length) return { value: null, diagnostics };

    let data: z.infer<typeof doc>;
    let raw: { channels?: Record<string, unknown>; operations?: Record<string, { action?: string; channel?: unknown; bindings?: Record<string, unknown> }> };
    try {
      const resolved = await dereference(structuredClone(located.data) as never, { resolve: { external: false } });
      raw = resolved as unknown as typeof raw;
      const checked = doc.safeParse(resolved);
      if (!checked.success) {
        for (const issue of checked.error.issues) {
          const path = issue.path.join(".");
          const [l, c] = pos(path);
          problem(l, c, `${path ? `"${path}" ` : ""}${issue.message}`, "Check it against the AsyncAPI 3 specification.");
        }
        return { value: null, diagnostics };
      }
      data = checked.data;
    } catch (err) {
      const message = err instanceof Error ? err.message.split("\n")[0] : String(err);
      problem(1, 1, `Invalid AsyncAPI document: ${message}`, "Only local references (#/components/…) are followed.");
      return { value: null, diagnostics };
    }

    const firstServer = Object.values(data.servers ?? {})[0]?.protocol;
    const channels: Record<string, Channel> = {};
    for (const [id, ch] of Object.entries(data.channels ?? {})) {
      const [line, col] = pos(`channels.${id}`);
      if (!ID_PATTERN.test(id)) {
        problem(line, col, `Channel id "${id}" must be kebab-case, because it becomes the event id (…/ev/${id}).`, "Rename the key under channels, e.g. student-registered.");
        continue;
      }
      // References keep their identity after dereferencing, so an operation's channel is the channel object itself.
      const ops = Object.values(raw.operations ?? {}).filter((o) => o.channel === raw.channels?.[id]);
      const msgs = Object.entries(ch.messages ?? {});
      if (!msgs.length) problem(line, col, `Channel "${id}" declares no messages, so it has no payload.`, undefined, "warning");
      channels[id] = {
        id,
        address: ch.address ?? id,
        title: ch.title,
        description: ch.description,
        protocol: Object.keys(ch.bindings ?? {})[0] ?? ch.servers?.[0]?.protocol ?? firstServer,
        messages: msgs.map(([key, m]) => m.name ?? m.title ?? key),
        // Several messages on one channel: every field of every message, each listed once.
        fields: [...new Map(msgs.flatMap(([, m]) => fieldsOf(m.payload as Schema)).map((f) => [f.name, f])).values()],
        sends: ops.some((o) => o.action === "send"),
        receives: ops.some((o) => o.action === "receive"),
        delivery: deliveryOf(ch.bindings, ops),
        // AsyncAPI marks messages, not channels: a channel is deprecated when every message on it is.
        ...(msgs.length && msgs.every(([, m]) => m.deprecated) ? { deprecated: true } : {}),
        line,
      };
    }
    return { value: { channels }, diagnostics };
  },
};

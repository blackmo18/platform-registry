import SwaggerParser from "@apidevtools/swagger-parser";
import { parseYamlLocated } from "../model/positions";
import type { Diagnostic, Field, Operation } from "../model/types";
import type { ApiContract, ContractAdapter, Webhook } from "./types";

const METHODS = ["get", "put", "post", "delete", "patch", "options", "head", "trace"] as const;

type Schema = {
  type?: string | string[];
  format?: string;
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  description?: string;
  "x-type"?: string;
};
type Param = { name: string; in: string; required?: boolean; description?: string; schema?: Schema };
type Op = {
  operationId?: string;
  deprecated?: boolean;
  security?: Record<string, string[]>[];
  "x-auth"?: string;
  tags?: string[];
  parameters?: Param[];
  requestBody?: { content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { description?: string; content?: Record<string, { schema?: Schema }> }>;
};

/** A readable type name for a JSON schema: uuid, timestamp, string[], or the x-type hint. */
export function typeName(s: Schema | undefined): string {
  if (!s) return "unknown";
  if (s["x-type"]) return s["x-type"];
  if (s.format === "uuid") return "uuid";
  if (s.format === "date-time") return "timestamp";
  if (s.type === "array") return `${typeName(s.items)}[]`;
  return Array.isArray(s.type) ? s.type.join(" | ") : (s.type ?? "object");
}

/** The note beside a field. A description that starts by saying "required" does not say it twice. */
export function fieldRule(required: boolean | undefined, description = ""): string | undefined {
  const rest = required ? description.replace(/^required(?:\s*[·,;:—–-]\s*|\.?$)/i, "") : description;
  return [required ? "required" : "", rest].filter(Boolean).join(" · ") || undefined;
}

const fieldsOf = (s: Schema | undefined): Field[] =>
  Object.entries(s?.properties ?? {}).map(([name, p]) => ({
    name,
    type: typeName(p),
    rule: fieldRule(s?.required?.includes(name), p.description),
  }));

/** A response body. A list shows the fields of its items as `[].title`; a body without named fields is one row. */
const bodyOf = (s: Schema | undefined): Field[] => {
  if (!s) return [];
  if (s.type !== "array") return fieldsOf(s);
  const items = fieldsOf(s.items).map((f) => ({ ...f, name: `[].${f.name}` }));
  return items.length ? items : [{ name: "[]", type: typeName(s.items), rule: undefined }];
};

const jsonBody = (c?: Record<string, { schema?: Schema }>) => c?.["application/json"]?.schema ?? Object.values(c ?? {})[0]?.schema;

export const openApiAdapter: ContractAdapter<ApiContract> = {
  async parse(source, file) {
    const diagnostics: Diagnostic[] = [];
    const located = parseYamlLocated(source);
    for (const e of located.syntaxErrors)
      diagnostics.push({ severity: "error", group: "Contracts", file, line: e.line, col: e.col, message: `YAML syntax: ${e.message}` });
    if (!located.data) return { value: null, diagnostics };

    let api: { paths?: Record<string, Record<string, Op>>; webhooks?: Record<string, Record<string, Op & { summary?: string; description?: string }>> };
    try {
      api = (await SwaggerParser.validate(structuredClone(located.data) as never)) as typeof api;
    } catch (err) {
      const message = err instanceof Error ? err.message.split("\n").slice(0, 3).join(" ") : String(err);
      diagnostics.push({ severity: "error", group: "Contracts", file, line: 1, col: 1, message: `Invalid OpenAPI document: ${message}`, hint: "Check it against the OpenAPI 3.1 specification." });
      return { value: null, diagnostics };
    }

    const operations: Record<string, Operation> = {};
    for (const [path, item] of Object.entries(api.paths ?? {})) {
      for (const method of METHODS) {
        const op = item[method];
        if (!op) continue;
        const where = located.positions[`paths.${path}.${method}.operationId`] ?? located.positions[`paths.${path}.${method}`] ?? [1, 1];
        if (!op.operationId) {
          diagnostics.push({ severity: "warning", group: "Contracts", file, line: where[0], col: where[1], message: `${method.toUpperCase()} ${path} has no operationId, so no feature can refer to it.` });
          continue;
        }
        const params = [...(item.parameters as unknown as Param[] | undefined ?? []), ...(op.parameters ?? [])];
        const responses = Object.entries(op.responses ?? {});
        const ok = responses.find(([code]) => code.startsWith("2"));
        operations[op.operationId] = {
          operationId: op.operationId,
          tag: op.tags?.[0] ?? "default",
          method: method.toUpperCase(),
          path,
          auth: op["x-auth"] ?? op.security?.flatMap((s) => Object.keys(s)).join(", "),
          ok: ok ? `${ok[0]} ${ok[1].description ?? ""}`.trim() : undefined,
          input: [
            ...params.map((p) => ({ name: p.name, type: typeName(p.schema), rule: [p.in, fieldRule(p.required, p.description)].filter(Boolean).join(" · ") })),
            ...fieldsOf(jsonBody(op.requestBody?.content)),
          ],
          output: bodyOf(jsonBody(ok?.[1].content)),
          errors: responses.filter(([code]) => !code.startsWith("2")).map(([code, r]) => [code, r.description ?? ""]),
          source: { file, line: where[0] },
          ...(op.deprecated ? { deprecated: true } : {}),
        };
      }
    }
    const webhooks: Record<string, Webhook> = {};
    for (const [name, item] of Object.entries(api.webhooks ?? {})) {
      const method = METHODS.find((m) => item[m]);
      if (!method) continue;
      const op = item[method];
      webhooks[name] = {
        name, method: method.toUpperCase(), description: op.description ?? op.summary,
        fields: fieldsOf(jsonBody(op.requestBody?.content)), line: (located.positions[`webhooks.${name}`] ?? [1, 1])[0],
      };
    }
    return { value: { operations, webhooks }, diagnostics };
  },
};

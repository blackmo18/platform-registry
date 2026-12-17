import Ajv2020 from "ajv/dist/2020";
import type { Diagnostic } from "../model/types";
import { typeName } from "./openapi";
import type { ContractAdapter, EventContract } from "./types";

const ajv = new Ajv2020({ strict: false });

/** Event payloads are JSON Schema files (draft 2020-12). */
export const eventSchemaAdapter: ContractAdapter<EventContract> = {
  async parse(source, file) {
    const diagnostics: Diagnostic[] = [];
    let schema: { title?: string; description?: string; properties?: Record<string, object>; required?: string[] };
    try {
      schema = JSON.parse(source);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      diagnostics.push({ severity: "error", group: "Contracts", file, line: 1, col: 1, message: `Invalid JSON: ${message}` });
      return { value: null, diagnostics };
    }
    if (!ajv.validateSchema(schema)) {
      const message = ajv.errorsText(ajv.errors, { separator: "; " });
      diagnostics.push({ severity: "error", group: "Contracts", file, line: 1, col: 1, message: `Not a valid JSON Schema: ${message}` });
      return { value: null, diagnostics };
    }
    const fields = Object.entries(schema.properties ?? {}).map(([name, p]) => ({
      name,
      type: typeName(p as never),
      rule: schema.required?.includes(name) ? "required" : undefined,
    }));
    return { value: { title: schema.title ?? "", description: schema.description, fields, line: 1 }, diagnostics };
  },
};

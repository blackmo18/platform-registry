import { z } from "zod";
import { isEntry, lookupOperation, referenceTo } from "./openapi-lookup";
import { lineLabel, type EntryKind } from "./types";

/** `entry: { http: <operationId> }`: an operation in the service's api.openapi.yaml. */
export const http: EntryKind<string, "http"> = {
  protocol: "http",
  schema: z.string().min(1).describe("operationId in the service's api.openapi.yaml"),
  example: "http: registerStudent",
  resolve(ref, ctx) {
    const op = lookupOperation(ref, ctx, "http", "HTTP");
    if (isEntry(op)) return op;
    // No response body (a 202 Accepted) means the caller only learns it was taken. A 204 says it is done: that is the answer.
    const reply = op.output.length || op.ok?.startsWith("204") ? "response" : "none";
    return {
      protocol: "http", ref, badge: "HTTP", label: `${op.method} ${op.path}`,
      rows: [["Operation", op.operationId], ["Method", op.method], ["Path", op.path], ["Auth", op.auth ?? "—"], ["Success", op.ok ?? "—"]],
      input: op.input, output: op.output, errors: op.errors, inputTitle: "Request fields", outputTitle: "Response fields",
      contractNote: "From the service contract (OpenAPI). Edit the contract file to change it.", source: op.source,
      reference: referenceTo(op, ctx),
      reply, repeats: reply === "none", outcome: reply === "none" && op.ok ? [["Reply", op.ok]] : [], deprecated: !!op.deprecated,
    };
  },
  unused(used, ctx) {
    for (const [key, f] of ctx.contracts.openapi)
      for (const op of Object.values(f.contract?.operations ?? {}))
        if (!used.has(`${key}#${op.operationId}`))
          ctx.report({ severity: "warning", group: "Contracts", file: op.source.file, line: op.source.line, col: 1, message: `Operation "${op.operationId}" is not used by any feature of ${lineLabel(key, ctx.contracts.openapi.keys())}.` });
  },
};

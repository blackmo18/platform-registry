import type { Operation } from "../model/types";
import { apiReferenceUrl } from "../urls";
import { closest } from "../text";
import type { EntryPoint } from "../model/types";
import { unresolved, type ResolveContext } from "./types";

/**
 * Finds an operation in the service's api.openapi.yaml, reporting a missing contract or name.
 * Shared by every entry that is an HTTP endpoint: `http` and `webhook`.
 */
export function lookupOperation(ref: string, ctx: ResolveContext, protocol: "http" | "webhook", badge: string): Operation | EntryPoint {
  const contract = ctx.contracts.openapi.get(ctx.service);
  const op = contract?.contract?.operations[ref];
  if (op) return op;
  if (!contract) {
    const expected = `${ctx.file.split("/").slice(0, 4).join("/")}/api.openapi.yaml`;
    ctx.report({ ...ctx.at, group: "Missing files", message: `entry ${protocol} "${ref}" needs the service contract, but ${expected} does not exist.`, hint: `Create the OpenAPI 3.1 file with an operation whose operationId is ${ref}.` });
    return unresolved(protocol, ref, badge, `Missing operation ${ref}`, { ref, reason: "the service has no OpenAPI contract", expectedFile: expected });
  }
  const ops = Object.keys(contract.contract?.operations ?? {});
  const guess = closest(ref, ops);
  if (contract.contract) ctx.report({ ...ctx.at, group: "Missing files", message: `operationId "${ref}" is not in ${contract.file}.`, hint: guess ? `Did you mean "${guess}"?` : `Available: ${ops.join(", ") || "none"}.` });
  return unresolved(protocol, ref, badge, `Missing operation ${ref}`, { ref, reason: "the operation is not in the service contract", expectedFile: contract.file });
}

/** The link from an HTTP or webhook entry to its operation in the API reference. */
export const referenceTo = (op: Operation, ctx: ResolveContext) => ({ label: "Open API reference", href: apiReferenceUrl(ctx.feature, op.tag, op.operationId) });

export const isEntry = (x: Operation | EntryPoint): x is EntryPoint => "protocol" in x;

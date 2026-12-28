import { camel, lineVersion, title } from "../templates";
import { ScaffoldError } from "../workspace";
import { append, parsed, toYaml } from "../yaml";
import { step, type EntryContext, type EntryPlan } from "./types";

const METHODS = ["get", "post", "put", "patch", "delete"];
const ID_ONLY = { type: "object", required: ["id"], properties: { id: { type: "string" } } };
const json = (schema: unknown) => ({ "application/json": { schema } });

/** Adds an operation to the service's api.openapi.yaml, creating the file if the service has none. */
function addOperation(ctx: EntryContext, method: string, route: string, operation: Record<string, unknown>) {
  if (!route.startsWith("/")) throw new ScaffoldError(`--path must start with "/": got "${route}".`);
  const operationId = camel(ctx.feature);
  const params = [...route.matchAll(/\{([^}]+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
  const all = [...params, ...((operation.parameters as { name: string }[] | undefined) ?? []).filter((q) => !params.some((p) => p.name === q.name))];
  const op = { operationId, summary: title(ctx.feature), ...operation, ...(all.length ? { parameters: all } : { parameters: undefined }) };
  const value = JSON.parse(JSON.stringify(op)) as Record<string, unknown>;

  const file = ctx.ws.find(`${ctx.contractDir}/api.openapi.yaml`);
  if (!file) {
    const api = { openapi: "3.1.0", info: { title: `${title(ctx.service)} API`, version: lineVersion(ctx.contractDir) }, paths: { [route]: { [method]: value } } };
    ctx.ws.create(`${ctx.contractDir}/api.openapi.yaml`, toYaml(api));
    return operationId;
  }
  const source = ctx.ws.read(file);
  const paths = parsed(source).paths ?? {};
  if (Object.values(paths).some((item) => Object.values(item as object).some((o) => o?.operationId === operationId)))
    throw new ScaffoldError(`operationId "${operationId}" is already in architecture/${file}. Pick another feature id.`);
  if (paths[route]?.[method]) throw new ScaffoldError(`${method.toUpperCase()} ${route} is already in architecture/${file}. Pass another --path.`);
  ctx.ws.update(file, paths[route] ? append(source, ["paths", route], method, value) : append(source, ["paths"], route, { [method]: value }));
  return operationId;
}

export function http(method: string | undefined, ctx: EntryContext): EntryPlan {
  if (!method || !METHODS.includes(method)) throw new ScaffoldError(`An HTTP entry needs a method: --entry http:post (${METHODS.join(", ")}).`);
  const takesBody = method === "post" || method === "put" || method === "patch";
  const operationId = addOperation(ctx, method, ctx.path ?? `/${ctx.feature}`, {
    ...(takesBody ? { requestBody: { required: true, content: json(ID_ONLY) } } : { parameters: [{ name: "id", in: "query", schema: { type: "string" } }] }),
    responses: method === "delete" ? { "204": { description: "Deleted" } } : { [method === "post" ? "201" : "200"]: { description: method === "post" ? "Created" : "OK", content: json(ID_ONLY) } },
  });
  return {
    entry: { http: operationId },
    processes: [step("validate-input", "validation", "Validate input", "Checks the request."), step("respond", "response", "Respond", "Returns the result.")],
  };
}

export function webhook(_detail: string | undefined, ctx: EntryContext): EntryPlan {
  if (!ctx.from) throw new ScaffoldError("A webhook entry needs its sender: --entry webhook --from Stripe (a name, or an address).");
  const operationId = addOperation(ctx, "post", ctx.path ?? `/webhooks/${ctx.feature}`, {
    requestBody: { required: true, content: json(ID_ONLY) },
    responses: { "200": { description: "Received" } },
  });
  return {
    entry: { webhook: { operation: operationId, from: ctx.from } },
    outcome: { ack: "on-success", idempotency: "id" },
    processes: [step("verify-sender", "validation", "Verify sender", "Checks the request really comes from the sender."), step("record", "processing", "Record", "Acts on what was received.")],
  };
}

import { z } from "zod";
import { isEntry, lookupOperation, referenceTo } from "./openapi-lookup";
import type { EntryKind } from "./types";

const value = z.strictObject({
  operation: z.string().min(1).describe("operationId of the receiving endpoint in the service's api.openapi.yaml"),
  from: z.string().min(1).describe("Who pushes it: a name, or the address of a service, resource or client"),
  event: z.string().min(1).optional().describe("The sender's event type, e.g. payment_intent.succeeded"),
  signature: z.string().min(1).optional().describe("How the request is proven to come from the sender, e.g. Stripe-Signature (HMAC-SHA256)"),
  "sender-retries": z.string().min(1).optional().describe("What the sender does when we do not answer 2xx"),
}).describe("Another system pushes to one of our endpoints");

/**
 * `entry: { webhook: { operation, from, … } }`: another system pushes to one of our endpoints.
 * The endpoint and its payload are a normal operation in api.openapi.yaml; the rest says who sends it.
 */
export const webhook: EntryKind<z.infer<typeof value>, "webhook"> = {
  protocol: "webhook",
  schema: value,
  example: "webhook: { operation: stripeEvents, from: Stripe, event: payment_intent.succeeded }",
  resolve(v, ctx) {
    const op = lookupOperation(v.operation, ctx, "webhook", "Webhook");
    if (isEntry(op)) return op;
    // A sender written as an address is checked; a plain name (Stripe) is shown as is.
    const sender = v.from.includes("/") ? ctx.resolve(v.from, ["service", "resource", "client"], "webhook from") : null;
    const from = sender?.to ? (ctx.entities[sender.to]?.name ?? v.from) : v.from;
    return {
      protocol: "webhook", ref: v.operation, badge: "Webhook", label: `${op.method} ${op.path} ← ${from}`,
      rows: [["From", from], ["Event", v.event ?? "—"], ["Operation", op.operationId], ["Method", op.method], ["Path", op.path]],
      input: op.input, output: [], errors: op.errors, inputTitle: "Webhook payload", outputTitle: "No reply",
      contractNote: "The payload is the operation's request body in the service contract (OpenAPI).", source: op.source,
      reference: referenceTo(op, ctx),
      reply: "none", repeats: true, deprecated: !!op.deprecated,
      outcome: [["Reply", op.ok ?? "—"], ...(v.signature ? [["Signature", v.signature] as [string, string]] : []), ...(v["sender-retries"] ? [["Sender retries", v["sender-retries"]] as [string, string]] : [])],
    };
  },
};

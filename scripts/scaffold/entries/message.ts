import { BROKERS, FROM_ASYNCAPI, type Broker } from "../../../src/core/brokers";
import { expectedFile, withVersion } from "../../../src/core/address";
import { assertNew, list } from "../listing";
import { ArchitectureLoader } from "../../../src/core/model/load";
import type { EventEntity, Resource } from "../../../src/core/model/types";
import { lineVersion, headerOf, pascal, title, withHeader } from "../templates";
import { ScaffoldError } from "../workspace";
import { append, parsed, toYaml } from "../yaml";
import { step, type EntryContext, type EntryPlan } from "./types";

type Kind = "queue" | "topic";

const DEFAULT_BROKER: Record<Kind, Broker> = { queue: "sqs", topic: "kafka" };
const RETRY = { attempts: 3, backoff: "30s" };
const PROCESSES = [step("validate-message", "validation", "Validate message", "Checks the payload."), step("handle-message", "processing", "Handle message", "Acts on the message.")];

/** Adds `uses: [{ to, how: consume }]` to the service, unless it lists it already. */
function uses(ctx: EntryContext, to: string) {
  const file = ctx.ws.find(`${ctx.dir}/service.yaml`)!;
  const source = ctx.ws.read(file);
  const listed: { to: string }[] = parsed(source).uses ?? [];
  if (!listed.some((u) => u.to === to)) ctx.ws.update(file, append(source, ["uses"], null, { to, how: "consume" }));
}

/** A channel this service receives, in its asyncapi.yaml. */
function addChannel(ctx: EntryContext, broker: Broker) {
  const channel = ctx.feature;
  const message = pascal(ctx.feature);
  const operation = `receive${message}`;
  const binding = Object.keys(FROM_ASYNCAPI).find((k) => FROM_ASYNCAPI[k] === broker)!;
  const parts = [
    { at: ["channels"], key: channel, value: { address: channel, messages: { [channel]: { $ref: `#/components/messages/${message}` } }, bindings: { [binding]: {} } } },
    { at: ["operations"], key: operation, value: { action: "receive", channel: { $ref: `#/channels/${channel}` } } },
    { at: ["components", "messages"], key: message, value: { payload: { type: "object", required: ["id"], properties: { id: { type: "string" } } } } },
  ];
  const file = ctx.ws.find(`${ctx.contractDir}/asyncapi.yaml`);
  if (!file) {
    const [channels, operations, messages] = parts.map((p) => ({ [p.key]: p.value }));
    ctx.ws.create(`${ctx.contractDir}/asyncapi.yaml`, toYaml({ asyncapi: "3.0.0", info: { title: `${title(ctx.service)} events`, version: lineVersion(ctx.contractDir) }, channels, operations, components: { messages } }));
    return;
  }
  let source = ctx.ws.read(file);
  const api = parsed(source);
  for (const p of parts) {
    const there = p.at.reduce((o, k) => o?.[k], api);
    if (there?.[p.key]) throw new ScaffoldError(`${p.at.join(".")}.${p.key} is already in architecture/${file}. Pick another feature id, or consume it with --from.`);
    source = append(source, p.at, p.key, p.value);
  }
  ctx.ws.update(file, source);
}

function addResource(ctx: EntryContext, id: string, type: Kind, broker: Broker, detail: string, events?: string[]) {
  const address = `${ctx.platform}/res/${id}`;
  assertNew(ctx.ws, address);
  const rel = expectedFile(withVersion(address, 0))!;
  const content = { ...headerOf("resource", id, id), type, broker, detail, owner: "TODO team", ...(events ? { events } : {}) };
  ctx.ws.create(rel, withHeader(ctx.ws.root, rel, "resource", toYaml(content)));
  list(ctx.ws, address, 0);
}

/** Consumes a channel that exists: nothing new but the feature, and what the service uses. */
async function consume(kind: Kind, ref: string, ctx: EntryContext): Promise<EntryPlan> {
  const address = ref.startsWith("ev/") ? `${ctx.platform}/${ctx.service}/${ref}` : ref;
  const { model } = await new ArchitectureLoader(ctx.ws.root).load();
  const all = Object.values(model.entities);
  const event = all.find((e): e is EventEntity => e.kind === "event" && e.address === address);
  if (!event) {
    const names = all.filter((e) => e.kind === "event").map((e) => e.address).join(", ");
    throw new ScaffoldError(`There is no channel "${address}". Channels: ${names || "none"}.`);
  }
  const carriers = all.filter((e): e is Resource => e.kind === "resource" && e.events.includes(address));
  const carrier = carriers.find((r) => r.type === kind) ?? carriers[0];
  // res/<id>, not the bare id: a queue is often named after the channel it carries, and a bare id would fit both.
  if (carrier) uses(ctx, carrier.address.startsWith(`${ctx.platform}/`) ? `res/${carrier.id}` : carrier.address);
  const key = event.fields[0]?.name;
  return { entry: { message: address }, outcome: { ack: "on-success", retry: RETRY, ...(key ? { idempotency: key } : {}) }, processes: PROCESSES };
}

const messageEntry = (kind: Kind) => async (detail: string | undefined, ctx: EntryContext): Promise<EntryPlan> => {
  if (ctx.from) return consume(kind, ctx.from, ctx);
  const broker = (detail || DEFAULT_BROKER[kind]) as Broker;
  const allowed = BROKERS.filter((b) => b !== "webhook");
  if (!allowed.includes(broker as (typeof allowed)[number])) throw new ScaffoldError(`Unknown broker "${broker}". Use one of: ${allowed.join(", ")}.`);

  addChannel(ctx, broker);
  const channel = `${ctx.platform}/${ctx.service}/ev/${ctx.feature}`;
  const resource = `${ctx.feature}-${kind}`;
  addResource(ctx, resource, kind, broker, `messages for ${ctx.feature}`, [channel]);
  if (kind === "queue") addResource(ctx, `${ctx.feature}-dlq`, "queue", broker, `messages ${ctx.feature} could not handle`);
  uses(ctx, `res/${resource}`);
  return {
    entry: { message: channel },
    outcome: { ack: "on-success", retry: RETRY, ...(kind === "queue" ? { "dead-letter": `res/${ctx.feature}-dlq` } : {}), idempotency: "id" },
    processes: PROCESSES,
  };
};

export const queue = messageEntry("queue");
export const topic = messageEntry("topic");

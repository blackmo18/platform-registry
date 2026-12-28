import { z } from "zod";
import { BROKER_LABEL } from "../brokers";
import { emitsOf } from "../model/effects";
import type { EventEntity, Feature, Resource } from "../model/types";
import { namesWithLines } from "../versions";
import { unresolved, type EntryKind } from "./types";

const nameOf = (e: { name: string } | undefined, a: string) => e?.name ?? a;

/** `entry: { message: <event address> }`: a channel in some service's asyncapi.yaml. */
export const message: EntryKind<string, "message"> = {
  protocol: "message",
  schema: z.string().min(1).describe("Address of an AsyncAPI channel: <platform>/<service>/ev/<channel>, or ev/<channel> in this service"),
  example: "message: student/student/ev/student-registered",
  resolve(ref, ctx) {
    const r = ctx.resolve(ref, ["event"], "entry message");
    const ev = r.to ? (ctx.entities[r.to] as EventEntity) : null;
    if (!ev) return { ...unresolved("message", ref, "Message", `Missing channel ${ref}`, r.missing ?? { ref, reason: "not found" }), event: null };
    const broker = ev.broker ? BROKER_LABEL[ev.broker] : "Message";
    return {
      protocol: "message", ref, event: ev.address, badge: broker, label: `consume ${ev.channel}`,
      rows: [["Channel", ev.channel], ["Broker", ev.broker ? BROKER_LABEL[ev.broker] : "—"], ["Messages", ev.messages.join(", ") || "—"], ["Owned by", nameOf(ctx.entities[ev.service], ev.service)]],
      input: ev.fields, output: [], errors: [], inputTitle: "Message payload", outputTitle: "No reply",
      contractNote: "From the owning service's asyncapi.yaml. Edit the channel's message to change it.", source: ev.source,
      reply: "none", repeats: true, outcome: ev.delivery, deprecated: !!ev.deprecated,
    };
  },
  complete(entry, feature, ctx) {
    if (!entry.event) return entry;
    const event = entry.event;
    const all = Object.values(ctx.entities);
    const through = all.filter((e): e is Resource => e.kind === "resource" && e.events.includes(event));
    // A publisher publishes to the channel itself, or to a queue or topic carrying it, in a step or in a function it calls.
    const carriers = new Set(through.map((t) => t.address));
    const publishers = all.filter((e): e is Feature => e.kind === "feature" && e.address !== feature && e.entry.event !== event
      && emitsOf(e.steps, e.entry, ctx.entities).some((x) => x.effect === "publish" && (x.to === event || carriers.has(x.to))));
    return {
      ...entry,
      rows: [...entry.rows, ["Published by", namesWithLines(publishers) || "—"], ["Through", through.map((t) => t.name).join(", ") || "—"]],
    };
  },
  unused(used, ctx) {
    for (const ev of Object.values(ctx.entities))
      if (ev.kind === "event" && ev.receives && !used.has(`${ev.service}#${ev.address}`))
        ctx.report({ severity: "warning", group: "Contracts", file: ev.source.file, line: ev.source.line, col: 1, message: `${ev.service} receives on channel "${ev.id}", but none of its features has entry: { message: ${ev.address} }.` });
  },
};

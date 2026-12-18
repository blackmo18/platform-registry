import type { Address } from "../address";
import { BROKER_LABEL } from "../brokers";
import type { Call, Effect, Emit, Entity, EntryPoint, FunctionEntity, Resource, Step } from "./types";

const WRITES = /^\s*(?:INSERT|UPDATE|UPSERT|DELETE|SET|PUT|MERGE|REPLACE|HSET|LPUSH|INCR)\b/i;
/** A lookup on another service: an HTTP GET or HEAD, or a gRPC method like Ledger.ListBalances. It changes nothing there. */
const READS = /^\s*(?:(?:GET|HEAD)\s|(?:\w+\.)?(?:Get|List|Find|Search|Lookup|Read|Fetch|Check|Verify|Validate|Describe|Count|Introspect)(?=[A-Z\s{(]|$))/;

/**
 * What a call does when its `effect:` is not written: publish to an event, queue or topic; write to or
 * read from a database or cache; call a service (a GET or a Get/List/Find… method is only a read). Calls to the channel the feature consumes, or to the
 * queue carrying it, are receiving and acknowledging, not effects.
 */
export function guessEffect(call: Call, step: Step, target: Entity, consumed: ReadonlySet<Address>): Effect | null {
  if (consumed.has(target.address)) return null;
  switch (target.kind) {
    case "event":
      return "publish";
    case "resource":
      if (target.type === "queue" || target.type === "topic") return "publish";
      if (target.type === "database" || target.type === "cache") return WRITES.test(call.sends ?? "") || (step.kind === "persistence" && !call.sends) ? "write" : "read";
      return "call";
    case "service":
    case "feature":
      return READS.test(call.sends ?? "") ? "read" : "call";
    default:
      return null; // functions run inside the feature
  }
}

const VERB = { publish: "publishes", write: "writes", call: "calls" } as const;

function describe(effect: Emit["effect"], t: Entity): { label: string; detail: string } {
  if (t.kind === "event") return { label: `${VERB[effect]} ${t.channel}`, detail: t.broker ? BROKER_LABEL[t.broker] : "event" };
  if (t.kind === "resource") return { label: `${VERB[effect]} ${t.name}`, detail: t.broker ? BROKER_LABEL[t.broker] : t.type };
  return { label: `${VERB[effect]} ${t.name}`, detail: t.kind };
}

/** Everything a feature publishes, writes or calls, in step order, one row per target and effect. */
/** The channel a feature is started by, and the queue carrying it: calls to them are receiving, not effects. */
export function consumedBy(entry: EntryPoint, entities: Readonly<Record<Address, Entity>>): Set<Address> {
  const consumed = new Set<Address>();
  if (entry.event) {
    consumed.add(entry.event);
    for (const e of Object.values(entities)) if (e.kind === "resource" && (e as Resource).events.includes(entry.event)) consumed.add(e.address);
  }
  return consumed;
}

export function emitsOf(steps: Step[], entry: EntryPoint, entities: Readonly<Record<Address, Entity>>): Emit[] {
  const rows = new Map<string, Emit>();
  // A call into a function with a process takes on what that function's steps do, credited to the calling step.
  const walk = (list: Step[], consumed: ReadonlySet<Address>, at: { step: string; call: string } | undefined, seen: Set<Address>) => {
    for (const st of list)
      for (const c of st.calls) {
        const t = c.to ? entities[c.to] : undefined;
        if (!t) continue;
        const here = at ?? { step: st.id, call: c.id };
        if (t.kind === "function") {
          const fn = t as FunctionEntity;
          if (fn.steps?.length && !seen.has(fn.address)) walk(fn.steps, new Set(), here, new Set([...seen, fn.address]));
          continue;
        }
        const effect = c.effect ?? guessEffect(c, st, t, consumed);
        if (!effect || effect === "read") continue;
        const key = `${effect} ${t.address}`;
        const row = rows.get(key) ?? { effect, to: t.address, ...describe(effect, t), calls: [] };
        if (!row.calls.some((x) => x.step === here.step && x.call === here.call)) row.calls.push(here);
        rows.set(key, row);
      }
  };
  walk(steps, consumedBy(entry, entities), undefined, new Set());
  return [...rows.values()];
}

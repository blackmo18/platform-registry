import type { Address } from "../address";
import { BROKER_LABEL } from "../brokers";
import type { Call, Effect, Emit, Entity, EntryPoint, Feature, FunctionEntity, Resource, Step } from "./types";

/** A lookup on another service: an HTTP GET or HEAD, or a gRPC method like Ledger.ListBalances. It changes nothing there. */
const READS = /^\s*(?:(?:GET|HEAD)\s|(?:\w+\.)?(?:Get|List|Find|Search|Lookup|Read|Fetch|Check|Verify|Validate|Describe|Count|Introspect)(?=[A-Z\s{(]|$))/;

/** The first word of a statement, command or method, for databases of any kind: `INSERT`, `PutItem`, `insertOne`, `HSET`. */
const words = (s: string) => new Set(s.split(" "));
const VERBS: [Effect, Set<string>][] = [
  ["create", words("insert create add append copy lpush rpush sadd xadd zadd")],
  ["delete", words("delete del remove drop truncate unlink destroy purge flushdb flushall lpop rpop spop lrem srem zrem hdel xdel")],
  ["update", words("update upsert set put merge replace patch modify save store write increment decrement incr incrby decr decrby expire persist setex setnx mset getset getdel hset hmset hsetnx hincrby zincrby")],
  ["read", words("select get find query scan read fetch list count exists search lookup load aggregate distinct match with unwind show describe explain values mget hget hgetall hmget hexists hkeys hvals hlen strlen ttl keys lrange llen lindex smembers sismember scard zrange zrangebyscore zscore zrank zcard xread xrange xlen")],
];
/** Clauses that can come after a reading start: `MATCH (s) SET s.age = 9`, `WITH due AS (…) DELETE FROM outbox`. */
const LATER = /\b(INSERT|CREATE|MERGE|UPDATE|SET|DELETE|REMOVE)\b/;

/** What a name does by its first word; `findOneAndUpdate` and `find_or_create` by what follows the and/or. */
function effectOfName(name: string): Effect | null {
  const parts = name.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
  while (parts.length > 1 && /^(?:batch|bulk|transact|async|try)$/.test(parts[0])) parts.shift();
  const of = (w: string | undefined) => VERBS.find(([, set]) => !!w && set.has(w))?.[0] ?? null;
  const first = of(parts[0]);
  const joined = parts.findIndex((w) => w === "and" || w === "or");
  return first === "read" && joined > 0 ? (of(parts[joined + 1]) ?? first) : first;
}

/** What a statement sent to a database or cache does there, or null when its words don't say. */
export function effectOfStatement(sends: string): Effect | null {
  const text = sends.trim();
  // A chain of methods: db.students.insertOne({…}), db.collection("students").find({…}). What is inside the brackets is data.
  if (/^[\w$]+(?:\.[\w$]+)*\(/.test(text)) {
    let depth = 0;
    const chain = [...text.replace(/"[^"]*"|'[^']*'/g, "")].filter((c) => (c === "(" ? depth++ === 0 : c === ")" ? (depth--, false) : depth === 0)).join("");
    const found = [...chain.matchAll(/([\w$]+)\(/g)].map((x) => effectOfName(x[1]));
    return found.find((e) => e && e !== "read") ?? found.find((e) => e) ?? null;
  }
  const name = /^[\w$]+(?:\.[\w$]+)*/.exec(text)?.[0].split(".").pop();
  const effect = name ? effectOfName(name) : null;
  const later = effect === "read" && /^(?:MATCH|WITH|UNWIND)\b/i.test(text) ? LATER.exec(text)?.[1] : undefined;
  return later ? effectOfName(later) : effect;
}

/** The values `effect:` takes. Every one but read is listed in Side effects. */
export const EFFECTS = ["create", "update", "delete", "publish", "read"] as const;

/**
 * A call whose effect cannot be told from what it reaches: another service, a feature or a system outside the
 * platforms. A POST may only check something and a GET may start a job, so the author says which (review 3.2).
 */
export function needsEffect(target: Entity): boolean {
  return target.kind === "service" || target.kind === "feature" || (target.kind === "resource" && target.type === "external");
}

/** What `sends` looks like, for the hint when `effect:` is missing on a call that needs it. */
export function looksLike(call: Call): "read" | "create" | "update" | "delete" {
  const s = call.sends ?? "";
  if (READS.test(s)) return "read";
  if (/^\s*DELETE\s/.test(s)) return "delete";
  if (/^\s*(?:PUT|PATCH)\s/.test(s)) return "update";
  return "create";
}

/**
 * What a call does when its `effect:` is not written. Guessed only where the target says it: an event, queue or
 * topic is published to; a database or cache is created in, updated, deleted from or read by the statement's verb,
 * and null when that verb isn't known (check asks for `effect:` then). A service, a feature or an external system is not guessed: `effect:` is required there, and
 * check warns without it. Calls to the channel the feature consumes, or to the queue carrying it, are receiving.
 */
export function guessEffect(call: Call, step: Step, target: Entity, consumed: ReadonlySet<Address>): Effect | null {
  if (consumed.has(target.address)) return null;
  if (target.kind === "event") return "publish";
  if (target.kind !== "resource") return null;
  if (target.type === "queue" || target.type === "topic") return "publish";
  if (target.type === "database" || target.type === "cache") {
    if (!call.sends) return step.kind === "persistence" ? "update" : "read";
    return effectOfStatement(call.sends);
  }
  return null;
}

/**
 * The word on a call's line in the diagram: what the call does to what it reaches. `call` is shown only where a
 * call to a service, feature or external system does not say its effect yet (check warns about it). A function,
 * or a feature of the same service, `runs`: its own steps say what changes.
 */
export function callVerb(call: Call, step: Step, target: Entity, consumed: ReadonlySet<Address>): Effect | "receive" | "call" | "runs" {
  if (call.inProcess) return "runs";
  if (target.kind === "function") return target.steps?.length ? "runs" : (call.effect ?? "runs");
  if (call.effect) return call.effect;
  if (consumed.has(target.address)) return "receive";
  const effect = guessEffect(call, step, target, consumed);
  if (effect) return effect;
  return target.kind === "resource" || needsEffect(target) ? "call" : "receive";
}

const VERB = { publish: "publishes", create: "creates in", update: "updates", delete: "deletes from" } as const;

function describe(effect: Emit["effect"], t: Entity): { label: string; detail: string } {
  if (t.kind === "event") return { label: `${VERB[effect]} ${t.channel}`, detail: t.broker ? BROKER_LABEL[t.broker] : "event" };
  if (t.kind === "resource") return { label: `${VERB[effect]} ${t.name}`, detail: t.broker ? BROKER_LABEL[t.broker] : t.type };
  return { label: `${VERB[effect]} ${t.name}`, detail: t.kind };
}

/** The channel a feature is started by, and the queue carrying it: calls to them are receiving, not effects. */
export function consumedBy(entry: EntryPoint, entities: Readonly<Record<Address, Entity>>): Set<Address> {
  const consumed = new Set<Address>();
  if (entry.event) {
    consumed.add(entry.event);
    for (const e of Object.values(entities)) if (e.kind === "resource" && (e as Resource).events.includes(entry.event)) consumed.add(e.address);
  }
  return consumed;
}

/**
 * `all` is the whole process, when `steps` is only part of it (one step, or one group's steps): a call to
 * a group then takes on what the group's steps do. For the whole process leave it out: the group's own
 * steps are in the list already.
 */
/** Everything a feature publishes, creates, updates or deletes, in step order, one row per target and effect. */
export function emitsOf(steps: Step[], entry: EntryPoint, entities: Readonly<Record<Address, Entity>>, all?: Step[]): Emit[] {
  const rows = new Map<string, Emit>();
  // A call into a function with a process, or a feature of the same service, takes on what its steps do, credited
  // to the calling step. A function without a process has only what the call's effect: says.
  const walk = (list: Step[], consumed: ReadonlySet<Address>, at: { step: string; call: string } | undefined, seen: Set<Address>) => {
    for (const st of list)
      for (const c of st.calls) {
        if (c.group) {
          const key = `group:${c.group}` as Address;
          if (all && !seen.has(key)) walk(all.filter((x) => x.group === c.group), consumed, at ?? { step: st.id, call: c.id }, new Set([...seen, key]));
          continue;
        }
        const t = c.to ? entities[c.to] : undefined;
        if (!t) continue;
        const here = at ?? { step: st.id, call: c.id };
        if (t.kind === "function") {
          const fn = t as FunctionEntity;
          if (fn.steps?.length) {
            if (!seen.has(fn.address)) walk(fn.steps, new Set(), here, new Set([...seen, fn.address]));
            continue;
          }
        }
        if (c.inProcess) {
          const f = t as Feature;
          if (f.steps?.length && !seen.has(f.address)) walk(f.steps, consumedBy(f.entry, entities), here, new Set([...seen, f.address]));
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

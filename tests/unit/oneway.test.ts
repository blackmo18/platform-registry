import { describe, expect, it } from "vitest";
import { asyncApiAdapter } from "@/core/contracts/asyncapi";
import { openApiAdapter } from "@/core/contracts/openapi";
import { ArchitectureLoader } from "@/core/model/load";
import { effectOfStatement, guessEffect } from "@/core/model/effects";
import type { Call, Diagnostic, Entity, EventEntity, Feature, Model, Step } from "@/core/model/types";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const find = (m: Model, text: string): Diagnostic | undefined => m.diagnostics.find((d) => d.message.includes(text));
const feature = (m: Model, a: string) => m.entities[a] as Feature;
const rows = (f: Feature) => Object.fromEntries(f.outcome ?? []);

const SYNC = "platforms/school/services/roster/features/sync-student/v1/feature.yaml";
const HOOK = "platforms/school/services/schools/features/school-updated/v1/feature.yaml";
const REGISTER = "platforms/student/services/student/features/register/v2/feature.yaml";
const NIGHTLY = "platforms/student/services/reporting/features/nightly-summary/v1/feature.yaml";
const ENROLL = "platforms/school/services/roster/features/enroll/v1/feature.yaml";

describe("contracts of one-way entries", () => {
  it("reads OpenAPI webhooks: name, method and payload", async () => {
    const src = `openapi: 3.1.0
info: { title: t, version: 1.0.0 }
paths: {}
webhooks:
  order-shipped:
    post:
      description: Sent when an order leaves the warehouse.
      requestBody:
        content:
          application/json:
            schema: { type: object, required: [orderId], properties: { orderId: { type: string } } }
      responses: { "200": { description: ok } }
`;
    const { value, diagnostics } = await openApiAdapter.parse(src, "api.openapi.yaml");
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(value!.webhooks["order-shipped"]).toMatchObject({ name: "order-shipped", method: "POST", description: "Sent when an order leaves the warehouse." });
    expect(value!.webhooks["order-shipped"].fields.map((f) => f.name)).toEqual(["orderId"]);
  });

  it("reads retries and the dead letter from an SQS redrive policy", async () => {
    const src = `asyncapi: 3.0.0
info: { title: t, version: 1.0.0 }
channels:
  jobs:
    address: jobs
    bindings:
      sqs:
        queue:
          name: jobs
          redrivePolicy: { deadLetterQueue: { name: jobs-dlq }, maxReceiveCount: 4 }
operations:
  take: { action: receive, channel: { $ref: "#/channels/jobs" } }
`;
    const { value } = await asyncApiAdapter.parse(src, "asyncapi.yaml");
    expect(value!.channels.jobs.delivery).toEqual([["Retry", "redelivered until 4 receives"], ["Dead letter", "jobs-dlq"]]);
  });
});

describe("one-way entries in the sample", async () => {
  const m = (await new ArchitectureLoader(SAMPLE).load()).model;

  it("knows which entries reply", () => {
    expect(feature(m, "student/student/register").entry.reply).toBe("response");
    expect(feature(m, "school/schools/get-school-grpc").entry.reply).toBe("response");
    expect(feature(m, "school/roster/sync-student").entry.reply).toBe("none");
    expect(feature(m, "student/reporting/nightly-summary").entry.reply).toBe("none");
    expect(feature(m, "school/schools/school-updated").entry.reply).toBe("none");
  });

  it("starts a feature from an inbound webhook", () => {
    const f = feature(m, "school/schools/school-updated");
    expect(f.entry).toMatchObject({ protocol: "webhook", badge: "Webhook", inputTitle: "Webhook payload" });
    expect(f.entry.label).toContain("POST /webhooks/registry");
    expect(f.input.map((x) => x.name)).toContain("schoolId");
    expect(rows(f)).toMatchObject({ Reply: "202 Accepted", Ack: "as soon as it arrives", Idempotency: "by schoolId" });
  });

  it("merges the contract's delivery rules with the feature's outcome", () => {
    const r = rows(feature(m, "school/roster/sync-student"));
    expect(r).toMatchObject({ Ack: "after 3. Delete message", Idempotency: "by studentId", Retry: "redelivered until 5 receives" });
    expect(r["Dead letter"]).toContain("roster-dlq");
    expect(feature(m, "school/roster/sync-student").outcome!.map(([k]) => k)).toEqual(["Ack", "Idempotency", "Retry", "Dead letter"]);
    expect(rows(feature(m, "student/reporting/nightly-summary"))).toEqual({ Retry: "2 ×, 10m apart", "If still running": "skip this run" });
  });

  it("has no Outcome on an entry that replies", () => {
    expect(feature(m, "student/student/register").outcome).toBeNull();
  });

  it("turns outbound webhooks into events a step can publish", () => {
    expect(m.entities["student/student/ev/registration-notice"]).toMatchObject({ kind: "event", broker: "webhook", sends: true } satisfies Partial<EventEntity>);
    expect(feature(m, "student/student/register").emits.map((e) => e.label)).toContain("publishes POST to subscribers");
  });
});

describe("emits", async () => {
  const m = (await new ArchitectureLoader(SAMPLE).load()).model;
  const emits = (a: string) => feature(m, a).emits.map((e) => `${e.effect} ${e.to}`);

  it("leaves out receiving and acknowledging the consumed message", () => {
    expect(emits("school/roster/sync-student")).toEqual(["update school/res/roster-db"]);
  });

  it("guesses create, update or delete from the statement and leaves reads out", () => {
    expect(emits("school/schools/school-updated")).toEqual(["update school/res/school-db"]);
    expect(emits("school/schools/by-id")).toEqual([]);
  });

  it("lists changes to a database or cache and publishes, not reads; a service's effect is never guessed", () => {
    expect(emits("student/student/register")).toEqual([
      "update student/student/res/registration-locks", "create student/res/student-db",
      "publish student/res/student-events", "publish student/res/notifications-topic", "publish student/student/ev/registration-notice",
    ]);
    const service = { kind: "service", address: "x/y" } as Entity;
    const cache = { kind: "resource", type: "cache", address: "x/c" } as Entity;
    const step = { kind: "persistence" } as Step;
    const guess = (target: Entity, sends: string) => guessEffect({ sends } as Call, step, target, new Set());
    expect(["GET /schools/{id}", "POST /introspect", "Ledger.PostEntry { id }", "GetSchool"].map((s) => guess(service, s))).toEqual([null, null, null, null]);
    expect(["SET NX lock:{id} EX 30", "GET school:{id}", "INSERT x", "DELETE FROM x"].map((s) => guess(cache, s))).toEqual(["update", "read", "create", "delete"]);
  });

  it.each([
    ["create", ["INSERT INTO students", "db.students.insertOne({ name: 'find()' })", 'db.collection("students").insertMany([a, b])', "CREATE (s:Student { id })", "LPUSH jobs {id}", "from('students').insert(row)"]],
    ["update", ["PutItem notices (status = queued)", "UpdateItem notices SET status = sent", "BatchWriteItem notices", "TransactWriteItems", "students.findOneAndUpdate({ id }, { $set: { age } })", "MATCH (s:Student) SET s.age = 9", "MERGE (s:Student { id })", "HSET student:{id}", "table.update_item(Key={id})", "studentRepository.save(student)"]],
    ["delete", ["DELETE FROM outbox", "DeleteItem notices", "db.students.deleteMany({ old: true })", "MATCH (s) DELETE s", "WITH due AS (SELECT id FROM outbox) DELETE FROM outbox", "DEL lock:{id}"]],
    ["read", ["SELECT roles WHERE id = :id FOR UPDATE", "GetItem notices", "Query notices BY sid = :sid", "db.students.find({ insert: update() }).sort({ id: 1 })", "db.students.countDocuments({})", "MATCH (s:Student) RETURN s", "WITH due AS (SELECT 1) SELECT * FROM due", "HGETALL student:{id}", "GET school:{id}"]],
    [null, ["EXEC close_year", "CALL close_year()", "the student", "POST /students/_doc"]],
  ])("reads %s from the statement of any database", (effect, statements) => {
    expect(statements.map((s) => [s, effectOfStatement(s)])).toEqual(statements.map((s) => [s, effect]));
  });

  it("warns when a statement doesn't say what it does, until effect: does", async () => {
    const sends = (text: string) => loadVariant((d) => replaceIn(d, HOOK, /^( *)sends: UPDATE schools.*$/m, `$1sends: ${text}`));
    const about = (v: typeof m) => v.diagnostics.filter((x) => /doesn't say whether it changes anything/.test(x.message));
    const v = await sends("EXEC touch_school");
    expect(about(v)).toEqual([expect.objectContaining({ severity: "warning", hint: expect.stringContaining("Add effect:") })]);
    expect(feature(v, "school/schools/school-updated").emits).toEqual([]);
    const said = await sends("EXEC touch_school\n        effect: update");
    expect(about(said)).toEqual([]);
    expect(feature(said, "school/schools/school-updated").emits.map((e) => `${e.effect} ${e.to}`)).toEqual(["update school/res/school-db"]);
    expect(about(m)).toEqual([]);
  });

  // Review 3.2: a change made in another service or outside system was missing from Side effects.
  it("lists a change in another service or outside system that the call says it makes", () => {
    expect(emits("fees/payments/create-payment")).toEqual(["create fees/res/payments-db", "create fees/res/payment-provider"]);
    expect(emits("fees/payments/payment-confirmed")).toContain("create fees/ledger/post-entry");
    expect(emits("notify/email/send-email")).toEqual(["create notify/res/email-provider", "update notify/res/notify-db"]);
    expect(feature(m, "fees/payments/create-payment").emits.map((e) => e.label)).toContain("creates in Payment provider");
    // A lookup that says effect: read stays out.
    expect(emits("fees/reconciliation/nightly-reconcile")).not.toContain("read fees/res/payment-provider");
    expect(emits("school/admins/add").some((e) => e.endsWith("identity/auth"))).toBe(false);
  });

  it("warns when a call to a service or outside system doesn't say its effect, and guesses one in the hint", async () => {
    const PAY = "platforms/fees/services/payments/features/create-payment/v1/feature.yaml";
    const v = await loadVariant(async (d) => {
      await replaceIn(d, PAY, "            effect: create\n", "");
      await replaceIn(d, PAY, "            gets: Student | 404\n            effect: read\n", "            gets: Student | 404\n");
    });
    const warns = v.diagnostics.filter((x) => x.file.endsWith(PAY) && /without saying what it does there/.test(x.message));
    expect(warns.map((x) => x.severity)).toEqual(["warning", "warning"]);
    expect(warns.map((x) => x.hint?.match(/looks like (\w+)/)?.[1])).toEqual(["read", "create"]);
    // Without effect:, the provider call is no longer listed: the warning is the only trace.
    expect(feature(v, "fees/payments/create-payment").emits.map((e) => e.to)).toEqual(["fees/res/payments-db"]);
  });

  it("asks for nothing on a database, queue or event: the target says what happens", () => {
    expect(m.diagnostics.filter((x) => /without saying what it does there/.test(x.message))).toEqual([]);
  });

  it("still lists a GET that says it changes something", async () => {
    const v = await loadVariant((d) => replaceIn(d, REGISTER, "            gets: School { id, name, address } | 404\n            effect: read", "            gets: School { id, name, address } | 404\n            effect: update"));
    expect(feature(v, "student/student/register").emits.map((e) => e.to)).toContain("school/schools");
  });

  it("lists each target once, with every call that reaches it", () => {
    const f = feature(m, "student/student/register");
    for (const e of f.emits) expect(e.calls.length).toBeGreaterThan(0);
    expect(new Set(f.emits.map((e) => `${e.effect} ${e.to}`)).size).toBe(f.emits.length);
  });

  it("lets a call say its effect", async () => {
    const v = await loadVariant((d) => replaceIn(d, HOOK, "        gets: rows updated", "        gets: rows updated\n        effect: read"));
    expect(feature(v, "school/schools/school-updated").emits).toEqual([]);
  });
});

describe("outcome diagnostics", () => {
  it("suggests the ack step meant", async () => {
    const m = await loadVariant((d) => replaceIn(d, SYNC, "ack: after delete-message", "ack: after delete-mesage"));
    expect(find(m, '"delete-mesage"')).toMatchObject({ severity: "error", file: SYNC, hint: 'Did you mean "after delete-message"?' });
  });

  it("wants a queue or topic as the dead letter", async () => {
    const m = await loadVariant((d) => replaceIn(d, SYNC, "dead-letter: res/roster-dlq", "dead-letter: res/roster-db"));
    expect(find(m, "must be a queue or a topic")).toMatchObject({ severity: "error", file: SYNC });
  });

  it("checks the idempotency key is in the payload", async () => {
    const m = await loadVariant((d) => replaceIn(d, HOOK, "idempotency: schoolId", "idempotency: schoolID"));
    expect(find(m, 'idempotency key "schoolID"')).toMatchObject({ file: HOOK, hint: 'Did you mean "schoolId"?' });
  });

  it("warns about an outcome on an entry that replies, and overlap off a schedule", async () => {
    const m = await loadVariant(async (d) => {
      await replaceIn(d, ENROLL, "processes:", "outcome:\n  overlap: skip\nprocesses:");
    });
    expect(find(m, "replies with a response")).toMatchObject({ severity: "warning", file: ENROLL });
    expect(find(m, "overlap only applies")).toMatchObject({ severity: "warning", file: ENROLL });
  });

  it("rejects an ack that is not one of the forms", async () => {
    const m = await loadVariant((d) => replaceIn(d, NIGHTLY, "overlap: skip", "overlap: skip\n  ack: later"));
    expect(m.diagnostics.some((x) => x.file === NIGHTLY && x.severity === "error")).toBe(true);
  });
});

import { briefMarkdown, featureBrief } from "@/core/context";
import { serviceView } from "@/core/landscape";
import { describe, expect, it } from "vitest";
import { asyncApiAdapter } from "@/core/contracts/asyncapi";
import { grpcAdapter } from "@/core/contracts/grpc";
import { fieldRule } from "@/core/contracts/openapi";
import { cronProblem, describeCron } from "@/core/entry/schedule";
import { ArchitectureLoader } from "@/core/model/load";
import type { Diagnostic, EventEntity, Feature, Model } from "@/core/model/types";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const find = (m: Model, text: string): Diagnostic | undefined => m.diagnostics.find((d) => d.message.includes(text));
const feature = (m: Model, a: string) => m.entities[a] as Feature;

describe("contract adapters", () => {
  it("reads rpcs, fields and streaming from a .proto file", async () => {
    const src = `syntax = "proto3";\npackage a.v1;\nservice Lookup {\n  rpc Get (Req) returns (stream Res);\n}\nmessage Req { string id = 1; repeated int32 tags = 2; map<string, string> meta = 3; }\nmessage Res { Req echo = 1; }\n`;
    const { value, diagnostics } = await grpcAdapter.parse(src, "x.proto");
    expect(diagnostics).toEqual([]);
    const rpc = value!.rpcs["Lookup.Get"];
    expect(rpc).toMatchObject({ fullName: "a.v1.Lookup.Get", request: "Req", response: "Res", serverStream: true, clientStream: false, line: 4 });
    expect(rpc.input.map((f) => `${f.name}:${f.type}`)).toEqual(["id:string", "tags:int32[]", "meta:map<string, string>"]);
  });

  it("reports a .proto syntax error with its line", async () => {
    const { value, diagnostics } = await grpcAdapter.parse(`syntax = "proto3";\n\nservice X {\n  rpc Y (A) returns B;\n}\n`, "x.proto");
    expect(value).toBeNull();
    expect(diagnostics[0]).toMatchObject({ severity: "error", line: 4 });
  });

  it("reads AsyncAPI channels: broker, payload and the operations on each", async () => {
    const src = `asyncapi: 3.0.0
info: { title: t, version: 1.0.0 }
servers:
  q: { host: h, protocol: sqs }
channels:
  order-placed:
    address: orders
    messages:
      m: { $ref: "#/components/messages/M" }
operations:
  get: { action: receive, channel: { $ref: "#/channels/order-placed" } }
components:
  messages:
    M: { payload: { type: object, required: [id], properties: { id: { type: string, format: uuid } } } }
`;
    const { value, diagnostics } = await asyncApiAdapter.parse(src, "asyncapi.yaml");
    expect(diagnostics).toEqual([]);
    expect(value!.channels["order-placed"]).toMatchObject({ address: "orders", protocol: "sqs", sends: false, receives: true, line: 6 });
    expect(value!.channels["order-placed"].fields).toEqual([{ name: "id", type: "uuid", rule: "required" }]);
  });

  it("rejects AsyncAPI 2 and channel ids that cannot be event ids", async () => {
    expect((await asyncApiAdapter.parse("asyncapi: 2.6.0\n", "a.yaml")).diagnostics[0].message).toContain("must be 3.x");
    const { diagnostics } = await asyncApiAdapter.parse("asyncapi: 3.0.0\nchannels:\n  OrderPlaced:\n    address: x\n", "a.yaml");
    expect(diagnostics[0]).toMatchObject({ line: 3, message: expect.stringContaining("kebab-case") });
  });

  it("never follows references to other files", async () => {
    const { diagnostics } = await asyncApiAdapter.parse('asyncapi: 3.0.0\nchannels:\n  a:\n    $ref: "../secret.yaml"\n', "a.yaml");
    expect(diagnostics[0].severity).toBe("error");
  });
});

describe("field rules", () => {
  it("says required once when the description says it too", () => {
    expect(fieldRule(true, "required · 1–120 chars")).toBe("required · 1–120 chars");
    expect(fieldRule(true, "Required")).toBe("required");
    expect(fieldRule(true, "required, unique")).toBe("required · unique");
    expect(fieldRule(true, "required for minors")).toBe("required · required for minors");
    expect(fieldRule(false, "required · when billed")).toBe("required · when billed");
    expect(fieldRule(false, undefined)).toBeUndefined();
  });

  it("never repeats it in the sample", async () => {
    const { model } = await new ArchitectureLoader(SAMPLE).load();
    const rules = Object.values(model.entities).flatMap((e) => (e.kind === "feature" ? [...e.input, ...e.output].map((f) => f.rule ?? "") : []));
    expect(rules.filter((r) => /required\W+required/i.test(r))).toEqual([]);
  });
});

describe("schedules", () => {
  it("checks cron fields", () => {
    expect(cronProblem("0 2 * * *")).toBeNull();
    expect(cronProblem("*/15 9-17 * * MON-FRI")).toBeNull();
    expect(cronProblem("@daily")).toBeNull();
    expect(cronProblem("0 24 * * *")).toContain("hour");
    expect(cronProblem("0 2 * *")).toContain("4 field");
  });

  it("describes common shapes in words", () => {
    expect(describeCron("0 2 * * *")).toBe("Every day at 02:00");
    expect(describeCron("30 8 * * 1-5")).toBe("Every weekday at 08:30");
    expect(describeCron("*/15 * * * *")).toBe("Every 15 minutes");
    expect(describeCron("0 2 1,15 * *")).toBe("0 2 1,15 * *");
  });
});

describe("entry points in the sample", async () => {
  const m = (await new ArchitectureLoader(SAMPLE).load()).model;

  it("starts features over HTTP, gRPC, messages and schedules", () => {
    expect(feature(m, "student/student/register").entry).toMatchObject({ protocol: "http", badge: "HTTP", label: "POST /students" });
    expect(feature(m, "school/schools/get-school-grpc").entry).toMatchObject({ protocol: "grpc", label: "rpc SchoolLookup.GetSchool", inputTitle: "GetSchoolRequest fields" });
    expect(feature(m, "school/schools/get-school-grpc").input.map((f) => f.name)).toEqual(["id", "with_address"]);
    expect(feature(m, "school/roster/sync-student").entry).toMatchObject({ protocol: "message", badge: "SQS", event: "school/roster/ev/roster-inbox" });
    expect(feature(m, "student/reporting/nightly-summary").entry).toMatchObject({ protocol: "schedule", label: "cron 0 2 * * *", inputTitle: "No input" });
    expect(feature(m, "student/reporting/nightly-summary").entry.rows).toContainEqual(["Runs", "Every day at 02:00"]);
  });

  it("turns AsyncAPI channels into events with their broker", () => {
    expect(m.entities["student/student/ev/student-registered"]).toMatchObject({ kind: "event", broker: "kafka", channel: "student.registered", sends: true } satisfies Partial<EventEntity>);
    expect(m.entities["student/student/ev/student-changed"]).toMatchObject({ broker: "sns" });
  });

  it("names who publishes a consumed message, and what carries it", () => {
    const rows = Object.fromEntries(feature(m, "student/reporting/rollup").entry.rows);
    expect(rows).toMatchObject({ Broker: "Kafka", "Published by": "Register student (v1, v2)", Through: "student-events" });
  });
});

describe("a publisher behind a function", () => {
  it("still names the feature that publishes", async () => {
    const FIND = "platforms/student/services/student/features/find/v1/feature.yaml";
    const m2 = await loadVariant(async (d) => {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(`${d}/platforms/student/services/student/functions/announce.yaml`, `apiVersion: registry/v1
kind: function
id: announce
version: 0.1.0
name: announce
type: function
description: Announces it.
signature: { input: [{ name: id, type: string }], output: [] }
processes:
  - id: publish
    kind: messaging
    label: Publish
    does: Publishes it.
    in: [id]
    rules: [Publishing fails → log it]
    calls: [{ to: ev/student-registered, sends: student.registered, gets: ack }]
`);
      await replaceIn(d, FIND, "    does: Drops internal columns.\n", "    does: Drops internal columns.\n    calls: [{ to: fn/announce, sends: id }]\n");
    });
    expect(Object.fromEntries((m2.entities["student/reporting/rollup"] as Feature).entry.rows)["Published by"]).toContain("Find student");
    expect(serviceView(m2, "student/student").events.find((e) => e.address === "student/student/ev/student-registered")!.from).toContain("student/student/find#shape-response");
    // What a function does belongs to the feature that calls it, so its brief says it.
    expect(briefMarkdown(featureBrief(m2, "student/student/find"))).toContain("in announce, Publish: rule: Publishing fails → log it");
  });
});

describe("entry diagnostics", () => {
  const ROLLUP = "platforms/student/services/reporting/features/rollup/v1/feature.yaml";
  const GRPC = "platforms/school/services/schools/features/get-school-grpc/v1/feature.yaml";
  const NIGHTLY = "platforms/student/services/reporting/features/nightly-summary/v1/feature.yaml";

  it("suggests the rpc meant, and warns about an rpc no feature uses", async () => {
    const m = await loadVariant((d) => replaceIn(d, GRPC, "grpc: SchoolLookup.GetSchool", "grpc: SchoolLookup.GetSchol"));
    expect(find(m, "GetSchol\"")).toMatchObject({ severity: "error", file: GRPC, hint: 'Did you mean "SchoolLookup.GetSchool"?' });
    expect(find(m, 'rpc "SchoolLookup.GetSchool" is not used')).toMatchObject({ severity: "warning" });
  });

  it("flags a missing channel, pointing at the AsyncAPI file", async () => {
    const m = await loadVariant((d) => replaceIn(d, ROLLUP, "ev/student-registered", "ev/student-registred"));
    expect(find(m, "student-registred")).toMatchObject({ severity: "error", hint: expect.stringContaining("student/student/ev/student-registered") });
    expect(find(m, "student-registred")?.message).toContain("asyncapi.yaml");
  });

  it("rejects two protocols at once, and a bad cron or time zone", async () => {
    const two = await loadVariant((d) => replaceIn(d, NIGHTLY, "entry:\n", "entry:\n  http: x\n"));
    expect(find(two, "exactly one of `http`")).toMatchObject({ file: NIGHTLY });
    const cron = await loadVariant((d) => replaceIn(d, NIGHTLY, '"0 2 * * *"', '"0 2 * * 9"'));
    expect(find(cron, "day-of-week")).toMatchObject({ file: NIGHTLY });
    const tz = await loadVariant((d) => replaceIn(d, NIGHTLY, "Europe/London", "Mars/Olympus"));
    expect(find(tz, "time zone")).toMatchObject({ file: NIGHTLY });
  });

  it("explains how to migrate the old api and trigger keys", async () => {
    const m = await loadVariant((d) => replaceIn(d, ROLLUP, "entry:\n  message:", "trigger:\n  event:"));
    expect(find(m, 'Unknown key "trigger"')?.hint).toContain("entry: { message:");
  });

  it("warns when a queue's broker and its channel's binding disagree", async () => {
    const m = await loadVariant((d) => replaceIn(d, "platforms/student/resources/notifications-topic/v1/resource.yaml", "broker: sns", "broker: sqs"));
    expect(find(m, "bound to SNS")).toMatchObject({ severity: "warning" });
  });

  it("lets an SQS queue subscribe to an SNS topic by listing its channel", async () => {
    const m = await loadVariant((d) => replaceIn(d, "platforms/notify/resources/notify-inbox/v1/resource.yaml", "  - notify/dispatcher/ev/notify-inbox", "  - notify/dispatcher/ev/notify-inbox\n  - student/student/ev/student-changed"));
    expect(find(m, "bound to SNS")).toBeUndefined();
  });

  it("asks to move an old event schema file into asyncapi.yaml", async () => {
    const m = await loadVariant((d) => replaceIn(d, ROLLUP, "id: rollup", "id: rollup").then(() =>
      import("node:fs/promises").then(({ mkdir, writeFile }) => mkdir(`${d}/platforms/student/services/student/events`, { recursive: true }).then(() => writeFile(`${d}/platforms/student/services/student/events/x.schema.json`, "{}")))));
    expect(find(m, "asyncapi.yaml")).toMatchObject({ file: "platforms/student/services/student/events/x.schema.json" });
  });
});

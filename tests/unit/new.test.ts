import { cp, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { Feature, Model, Service } from "@/core/model/types";
import { scaffold, type NewOptions } from "../../scripts/scaffold";
import { loadVariant, SAMPLE } from "./helpers";

type Args = Omit<NewOptions, "root">;

/** Scaffolds into a throwaway copy of the samples and loads the result. */
const make = (...all: Args[]) =>
  loadVariant(async (root) => {
    for (const a of all) await scaffold({ ...a, root });
  });

const feature = (address: string, entry: string, more: Partial<Args> = {}): Args => ({ kind: "feature", address, entry, ...more });
const problems = (m: Model) => m.diagnostics.map((d) => `${d.severity} ${d.file}:${d.line} ${d.message}`);
const protocolOf = (m: Model, a: string) => (m.entities[a] as Feature).entry.protocol;
const usesOf = (m: Model, a: string) => (m.entities[a] as Service).uses.map((u) => u.to);

const ENTRIES: [string, string, Partial<Args>?][] = [
  ["http:get", "http"],
  ["http:post", "http", { path: "/things/{id}/notes" }],
  ["grpc", "grpc"],
  ["cron", "schedule"],
  ["cron:*/15 * * * *", "schedule"],
  ["every:15m", "schedule"],
  ["queue", "message"],
  ["queue:rabbitmq", "message"],
  ["topic", "message"],
  ["topic:pubsub", "message"],
  ["webhook", "webhook", { from: "Stripe" }],
  ["fn", "fn", {}],
];

describe("npm run new -- feature … --entry", () => {
  it.each(ENTRIES)("%s: passes check in a platform and service it creates", async (entry, protocol, more) => {
    const m = await make(feature("billing/invoices/do-thing", entry, { createParent: true, ...more }));
    expect(problems(m)).toEqual([]);
    expect(protocolOf(m, "billing/invoices/do-thing")).toBe(protocol);
    expect((m.entities["billing/invoices/do-thing"] as Feature).entry.fn).toMatchObject({ name: "doThing", visibility: "private" });
  });

  it("adds every entry type to one service, one after another", async () => {
    const all = ENTRIES.map(([entry, , more], i) => feature(`billing/invoices/thing-${i}`, entry, { createParent: true, ...more, path: more?.path ? "/other/{id}" : undefined }));
    const m = await make(...all);
    expect(problems(m)).toEqual([]);
    expect((m.entities["billing/invoices"] as Service).features).toHaveLength(ENTRIES.length);
  });

  it.each(ENTRIES)("%s: passes check in a sample service that already has contracts", async (entry, _protocol, more) => {
    const m = await make(feature("student/student/do-thing", entry, more));
    expect(problems(m)).toEqual([]);
  });

  it("adds an rpc to a service's existing .proto", async () => {
    const m = await loadVariant(async (root) => {
      const changes = await scaffold({ ...feature("school/schools/archive-school", "grpc"), root });
      expect(changes).toContainEqual({ path: "platforms/school/services/schools/contracts/v1/schools.proto", action: "updated" });
    });
    expect(problems(m)).toEqual([]);
    expect((m.entities["school/schools/archive-school"] as Feature).entry.ref).toBe("SchoolLookup.ArchiveSchool");
  });

  it("creates the queue and its dead-letter queue, and records that the service uses the queue", async () => {
    const m = await make(feature("student/reporting/import-rows", "queue"));
    expect(Object.keys(m.entities)).toEqual(expect.arrayContaining(["student/res/import-rows-queue", "student/res/import-rows-dlq"]));
    expect(usesOf(m, "student/reporting")).toEqual(expect.arrayContaining(["student/res/import-rows-queue", "student/res/reporting-db"]));
  });

  it("consumes an existing channel with --from, adding no contract", async () => {
    const m = await loadVariant(async (root) => {
      const changes = await scaffold({ ...feature("fees/ledger/count-students", "topic", { from: "student/student/ev/student-registered" }), root });
      expect(changes.map((c) => c.path).filter((p) => /asyncapi|resources/.test(p))).toEqual([]);
    });
    expect(problems(m)).toEqual([]);
    expect(usesOf(m, "fees/ledger")).toContain("student/res/student-events");
  });

  it("only adds lines to the files it edits", async () => {
    const files = ["platforms/student/services/student/contracts/v1/api.openapi.yaml", "platforms/student/services/student/contracts/v1/asyncapi.yaml", "platforms/student/services/student/service.yaml"];
    await loadVariant(async (root) => {
      await scaffold({ ...feature("student/student/do-thing", "http:post"), root });
      await scaffold({ ...feature("student/student/take-thing", "queue"), root });
      for (const f of files) {
        const after = (await readFile(path.join(root, f), "utf8")).split("\n");
        let at = 0;
        for (const line of (await readFile(path.join(SAMPLE, f), "utf8")).split("\n")) {
          at = after.indexOf(line, at) + 1;
          expect(at, `${f} lost "${line}"`).toBeGreaterThan(0);
        }
      }
    });
  });
});

describe("--create-parent", () => {
  it("leaves a platform and service that already exist alone, but for the line the service now lists", async () => {
    await loadVariant(async (root) => {
      const changes = await scaffold({ ...feature("student/student/do-thing", "http:get", { createParent: true }), root });
      expect(changes.filter((c) => /platform\.yaml|service\.yaml/.test(c.path))).toEqual([{ path: "platforms/student/services/student/service.yaml", action: "updated" }]);
    });
  });

  it("finds a parent saved as .yml instead of creating a second one", async () => {
    const m = await loadVariant(async (root) => {
      const dir = path.join(root, "platforms/student");
      await rename(path.join(dir, "platform.yaml"), path.join(dir, "platform.yml"));
      const changes = await scaffold({ ...feature("student/student/do-thing", "http:get", { createParent: true }), root });
      expect(changes.map((c) => c.path)).not.toContain("platforms/student/platform.yaml");
    });
    expect(problems(m)).toEqual([]);
  });

  it("works for other kinds too", async () => {
    const m = await make({ kind: "resource", address: "billing/res/bill-db", createParent: true });
    expect(m.entities["billing/res/bill-db"]).toBeDefined();
  });

  it.each([
    ["a platform library", "library", "billing/lib/rules", "platforms/billing/libraries/rules/v0/library.yaml"],
    ["a service library", "library", "billing/invoices/lib/rules", "platforms/billing/services/invoices/libraries/rules/v0/library.yaml"],
    ["a function in a service library", "function", "billing/invoices/lib/rules/round-total", "platforms/billing/services/invoices/libraries/rules/v0/functions/round-total.yaml"],
    ["a service resource", "resource", "billing/invoices/res/cache", "platforms/billing/services/invoices/resources/cache/v0/resource.yaml"],
  ])("creates %s and everything above it", async (_name, kind, address, file) => {
    let paths: string[] = [];
    const m = await loadVariant(async (root) => {
      paths = (await scaffold({ kind, address, root, createParent: true })).map((c) => c.path);
    });
    expect(paths).toContain(file);
    expect(m.entities[address]).toBeDefined();
  });
});

describe("explicit loading", () => {
  it.each([
    ["feature", "student/student/do-thing", "platforms/student/services/student/features/do-thing/v0/feature.yaml", "platforms/student/services/student/service.yaml", "features", "do-thing"],
    ["resource", "student/scratch", "platforms/student/resources/scratch/v0/resource.yaml", "platforms/student/platform.yaml", "resources", "scratch"],
    ["resource", "student/student/res/scratch", "platforms/student/services/student/resources/scratch/v0/resource.yaml", "platforms/student/services/student/service.yaml", "resources", "scratch"],
    ["library", "student/lib/tools", "platforms/student/libraries/tools/v0/library.yaml", "platforms/student/platform.yaml", "libraries", "tools"],
    ["library", "tools", "libraries/tools/v0/library.yaml", "registry.yaml", "libraries", "tools"],
    ["client", "kiosk", "clients/kiosk/v0/client.yaml", "registry.yaml", "clients", "kiosk"],
  ])("a new %s (%s) starts at v0 and its parent lists it", async (kind, address, file, parent, key, id) => {
    let changes: { path: string; action: string }[] = [];
    let listed: unknown;
    await loadVariant(async (root) => {
      changes = await scaffold({ kind, address, root });
      listed = (parse(await readFile(path.join(root, parent), "utf8")) as Record<string, Record<string, string>>)[key]?.[id];
    });
    expect(changes).toContainEqual({ path: file, action: "created" });
    expect(changes).toContainEqual({ path: parent, action: "updated" });
    expect(listed).toBe("v0");
  });

  it("puts a library function into the line its library's parent lists", async () => {
    const paths: string[] = [];
    await loadVariant(async (root) => {
      paths.push(...(await scaffold({ kind: "function", address: "lib/shared/trim", root })).map((c) => c.path));
    });
    expect(paths).toEqual(["libraries/shared/v2/functions/trim.yaml"]);
  });

  it("makes registry.yaml when there is none", async () => {
    let text = "";
    await loadVariant(async (root) => {
      await rm(path.join(root, "registry.yaml"));
      await expect(scaffold({ kind: "client", address: "kiosk", root })).resolves.toContainEqual({ path: "registry.yaml", action: "created" });
      text = await readFile(path.join(root, "registry.yaml"), "utf8");
    });
    expect(parse(text)).toEqual({ apiVersion: "registry/v1", kind: "registry", clients: { kiosk: "v0" } });
  });

  it("gives a new platform and service empty maps to list their children in", async () => {
    let platform: unknown, service: unknown;
    await loadVariant(async (root) => {
      await scaffold({ kind: "service", address: "billing/invoices", root, createParent: true });
      platform = parse(await readFile(path.join(root, "platforms/billing/platform.yaml"), "utf8"));
      service = parse(await readFile(path.join(root, "platforms/billing/services/invoices/service.yaml"), "utf8"));
    });
    expect(platform).toMatchObject({ resources: {}, libraries: {} });
    expect(service).toMatchObject({ features: {}, resources: {}, libraries: {} });
  });

  it("lists the queue and dead-letter queue a queue entry creates in the platform", async () => {
    let platform: Record<string, Record<string, string>> = {};
    const m = await loadVariant(async (root) => {
      await scaffold({ ...feature("student/student/on-thing", "queue"), root });
      platform = parse(await readFile(path.join(root, "platforms/student/platform.yaml"), "utf8"));
    });
    expect(platform.resources).toMatchObject({ "on-thing-queue": "v0", "on-thing-dlq": "v0" });
    expect(m.entities["student/res/on-thing-queue"]).toBeDefined();
  });
});

describe("what stops it", () => {
  /** Runs one command that should fail, and checks nothing changed. */
  async function refused(args: Args, message: RegExp) {
    await loadVariant(async (root) => {
      const before = `${root}-before`;
      await cp(root, before, { recursive: true });
      await expect(scaffold({ ...args, root })).rejects.toThrow(message);
      const { execFileSync } = await import("node:child_process");
      expect(() => execFileSync("diff", ["-r", before, root])).not.toThrow();
      execFileSync("rm", ["-rf", before]);
    });
  }

  it("a missing platform or service, unless asked to create it", () => refused(feature("billing/invoices/pay", "http:post"), /billing does not exist[\s\S]*--create-parent/));
  it("a feature that exists", () => refused(feature("student/student/register", "http:post"), /exists already.*listed in .*service\.yaml as v2.*--major/));
  it("an id its parent lists, though its folder is gone", async () => {
    await loadVariant(async (root) => {
      await rm(path.join(root, "platforms/school/resources/roster-db"), { recursive: true });
      await expect(scaffold({ kind: "resource", address: "school/roster-db", root })).rejects.toThrow(/listed in architecture\/platforms\/school\/platform\.yaml as v1/);
    });
  });
  // A new operation goes into the service's newest contract line (v2), so the name must be free there.
  it("an operationId in use", () => refused(feature("student/student/register-student", "http:post"), /registerStudent/));
  it("a method and path in use", () => refused(feature("student/student/add-one", "http:post", { path: "/students" }), /POST \/students/));
  it("an http entry with no method", () => refused(feature("student/student/do-thing", "http"), /http:post/));
  it("an unknown entry", () => refused(feature("student/student/do-thing", "soap"), /http:<method>/));
  it("an unknown broker", () => refused(feature("student/student/do-thing", "queue:carrier-pigeon"), /sqs/));
  it("a bad cron", () => refused(feature("student/student/do-thing", "cron:* *"), /cron needs 5/));
  it("a webhook with no sender", () => refused(feature("student/student/do-thing", "webhook"), /--from/));
  it("a channel that does not exist", () => refused(feature("student/student/do-thing", "topic", { from: "student/student/ev/nope" }), /no channel/i));
  it("--entry on something that is not a feature", () => refused({ kind: "service", address: "student/extra", entry: "cron" }, /only a feature/i));
  it("a bad id in a parent", () => refused(feature("Billing/invoices/pay", "cron", { createParent: true }), /not a valid id/));

  it("writes nothing on a dry run", async () => {
    await loadVariant(async (root) => {
      const changes = await scaffold({ ...feature("billing/invoices/pay", "queue", { createParent: true, dryRun: true }), root });
      expect(changes.length).toBeGreaterThan(3);
      await expect(readFile(path.join(root, "platforms/billing/platform.yaml"), "utf8")).rejects.toThrow();
    });
  });
});

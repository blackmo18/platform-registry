import { z } from "zod";
import { ARM_PATTERN } from "./arms";
import { ID_PATTERN, RESERVED_IDS } from "../address";
import { BROKERS } from "../brokers";
import { EntrySchema } from "../entry";
import { PATTERN_IDS, STYLE_IDS } from "../patterns";

/**
 * One strict schema per entity kind. Strict means an unknown or misspelt key is an error,
 * so a wrong file is rejected instead of being half-understood.
 */
export const API_VERSION = "registry/v1";

const id = z
  .string()
  .regex(ID_PATTERN, "must be kebab-case: lower-case letters, digits and single dashes")
  .refine((v) => !RESERVED_IDS.has(v), "is a reserved word (fn, ev, res, lib, client)");
const semver = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/, "must be a semantic version such as 1.2.0");
const text = z.string().min(1);
const ref = z.string().min(1).describe("Address of another entity, e.g. school/res/roster-db, lib/shared/validate-uuid or a bare id in the same platform");

const header = {
  apiVersion: z.literal(API_VERSION, { error: `apiVersion must be "${API_VERSION}"` }).describe(`Always ${API_VERSION}`),
  id: id.describe("kebab-case; must match the file or folder name"),
  version: semver.describe("Semantic version of this file; bump it when the file changes"),
  name: text.describe("Display name shown on boxes and cards"),
};

const use = z.strictObject({ to: ref, how: z.string().optional().describe("What it is used for; shown on the line") });

/**
 * Where a version is in its life. `current` is never written in a version file: the parent file names the
 * default line (service.yaml features:, platform.yaml resources:, registry.yaml clients:, …), and that line
 * is `current` in the model.
 */
export const STATUSES = ["draft", "current", "live", "deprecated", "archived"] as const;
export const FILE_STATUSES = ["draft", "live", "deprecated", "archived"] as const;
const lifecycle = {
  status: z.enum(FILE_STATUSES).describe("draft: not served yet · live: served · deprecated: served, callers should move · archived: no longer served, kept as a record. Which line is the default is said by the parent file, not here"),
  sunset: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date, YYYY-MM-DD").optional().describe("Deprecated versions: the day it stops being served; check warns once it has passed"),
};
/** A parent's list of children: id → the line its bare address loads. */
const lines = (what: string) =>
  z.record(id, z.string().regex(/^v(?:0|[1-9]\d*)$/, "must name a line, such as v1")).describe(`Every ${what} it loads, each with the line its bare address names, e.g. { register: v2 }. A folder not listed here is not loaded`);

export const PlatformSchema = z.strictObject({
  ...header,
  kind: z.literal("platform"),
  code: z.string().optional().describe("Catalogue code, e.g. PLT-SCH-002"),
  owner: text.describe("Team that owns it"),
  repo: z.string().optional().describe("Where the code lives, as host/owner/name[/folder]: the paths in code-map/ start there. Text such as Owned elsewhere is fine when there is no repo to link to"),
  description: text.describe("What the platform is for, in a sentence or two"),
  resources: lines("platform resource").optional(),
  libraries: lines("platform library").optional(),
});

/** Who may call a service's endpoints, narrowest first. Each value includes the ones before it. */
export const FACINGS = ["internal", "platforms", "client"] as const;

export const ServiceSchema = z.strictObject({
  ...header,
  kind: z.literal("service"),
  code: z.string().optional().describe("Catalogue code, e.g. SVC-SCH-STU"),
  facing: z.enum(FACINGS).describe("Who may call its endpoints. internal: services of its own platform; platforms: services of other platforms too; client: client apps too"),
  owner: text.describe("Team that owns it"),
  runtime: text.describe("Language, framework or platform it runs on"),
  style: z.enum(STYLE_IDS).optional().describe("How its code is arranged. Its layers are linked in code-map/ as <service>#<layer>"),
  repo: z.string().optional().describe("Where the code lives, as host/owner/name[/folder]: the paths in code-map/ start there. Text such as Owned elsewhere is fine when there is no repo to link to"),
  provides: z.string().optional().describe("What other platforms get from it; labels lines on the home page"),
  description: text.describe("What the service does"),
  uses: z.array(use).optional().describe("Everything it depends on: resources, services, events, functions"),
  features: lines("feature").optional(),
  resources: lines("service resource").optional(),
  libraries: lines("service library").optional(),
});

export const STEP_KINDS = ["validation", "transform", "processing", "integration", "persistence", "messaging", "response"] as const;

const call = z.strictObject({
  id: id.optional().describe("Defaults to the last segment of `to`"),
  to: ref.describe("What is called: a resource, service, feature, function or event, or the id of a group of this process (it runs like a function, then the step goes on)"),
  sends: z.union([z.string(), z.array(z.string().min(1, "must not be empty")).min(1, "must name at least one input")]).optional().describe("What goes out: a query, request or message, in a line. On a direct call to a feature (same service, or through its fn), a list of the inputs it is given, such as [id, lastName], checked against its contract; text is not checked"),
  gets: z.string().optional().describe("What comes back, including failures"),
  effect: z.enum(["create", "update", "delete", "publish", "read"], { error: "effect is one of create, update, delete, publish or read (write and call were replaced: say what the call changes there)" }).optional().describe("What the call does where it lands: create, update, delete, publish or read. Every value but read is listed in the feature's Side effects. Required on a call to another service, its feature, or an external system; guessed elsewhere: publish to an event, queue or topic, and create, update or delete in a database or cache by the statement or method sends starts with; check asks for it when that says nothing. Not used on a call to a group (say async: true there instead) or to a feature of the same service, whose own steps say what changes."),
  async: z.boolean().optional().describe("Start the call and go on without waiting for it. On a call to a group of this process nothing comes back (no gets:, and the group has no out:). On any other call gets: may stay: it says what the target answers, which nobody waits for. Leave it out for the usual call, which is waited for."),
});

const duration = z.string().regex(/^\d+(?:ms|s|m|h|d)$/, "must be a number and a unit: 500ms, 30s, 15m, 2h or 1d");

/** How a one-way entry is acknowledged, retried and dead-lettered. Anything left out comes from the contract. */
const outcome = z
  .strictObject({
    ack: z.string().regex(/^(?:on-receive|on-success|after [a-z0-9]+(?:[-_][a-z0-9]+)*)$/, "must be on-receive, on-success or after <step-or-group-id>").optional().describe("When the message is acknowledged: on-receive, on-success, or after <step-or-group-id> (after a group: once its last step is done)"),
    retry: z.strictObject({ attempts: z.number().int().min(0).describe("Tries after the first; 0 means never retried"), backoff: duration.optional().describe("Wait between tries") }).optional().describe("{ attempts, backoff? }: how often a failed run is tried again, and how far apart (500ms, 30s, 15m, 2h, 1d)"),
    "dead-letter": ref.optional().describe("A queue or topic resource that failed messages go to"),
    idempotency: z.string().min(1).optional().describe("The payload field that makes a repeat delivery harmless"),
    overlap: z.enum(["skip", "queue", "allow"]).optional().describe("Schedules: what happens if the last run is still going"),
  })
  .describe("How a one-way entry (message, webhook, schedule) is acknowledged, retried and dead-lettered");

const nodeIdText = z.string().regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, "step and group ids use lower-case letters, digits, - or _");
const payloadName = z.string().regex(/^[A-Za-z][\w.-]*$/, "a payload name is a word such as ValidRequest, school or Student.v2");
/** A list is a contract and is checked; a string is a free-text note and is not. */
const payloads = (what: string) =>
  z.union([z.string(), z.array(payloadName)]).describe(`${what}: a list of payload names such as [ValidRequest, School], checked against the flow. Text is not checked and gets a warning, except as the reply of a last step`);
const link = z.strictObject({
  to: nodeIdText.describe("Id of the step that runs next. To start a group, call it from a step instead"),
  when: text.optional().describe("Replaced: a branch is written next: { when: [- <condition> -> <step>, - else -> <step>] }"),
  pass: z.array(payloadName).optional().describe("What goes along this link; defaults to everything in the sender's out"),
}).describe("A jump to the step that runs next");
const ARM_HELP = "an arm is `<condition> -> <step>` (or `then`), and the last may be `else -> <step>`; quote an arm whose condition has `: `, and note that ` #` starts a comment";
const armString = z.string().regex(new RegExp(ARM_PATTERN), ARM_HELP);
const arm = z
  .union([
    armString,
    z.record(armString, z.strictObject({ pass: z.array(payloadName).optional().describe("What goes along this arm; defaults to everything in the sender's out") })).refine((o) => Object.keys(o).length === 1, ARM_HELP),
  ], { error: ARM_HELP })
  .describe("`<condition> -> <step>` or `else -> <step>` (`end` ends the process); { \"<arm>\": { pass: [...] } } to say what goes along");
const branch = z.strictObject({
  on: id.optional().describe("The id of a call of this step whose answer the arms match, e.g. on: lookup with arms 1 row -> …, 0 rows -> …"),
  when: z.array(arm).min(1, "when needs at least one arm: - <condition> -> <step>").describe("Arms tried top to bottom; the first that holds wins. The last may be else -> <step>; else is optional, and without it the item after this one runs"),
}).describe("A branch, like Kotlin's when");
const next = z
  .union([z.literal("end"), z.array(link).min(1, "next needs at least one link, or write next: end"), branch])
  .describe("Where the flow goes next: end; a jump, [{ to, pass? }]; or a branch, { on?, when: [- <condition> -> <step>, - else -> <step>] }. Left out, it goes to the item after this one. A response step ends the process by itself");

const pattern = z.strictObject({
  use: z.enum(PATTERN_IDS).describe("The pattern"),
  why: text.describe("The reason it was chosen, so a reviewer can judge it"),
  roles: z.record(nodeIdText, z.union([nodeIdText, z.array(nodeIdText).min(1)])).describe("Who plays which role: a step of the group, a call of the step, or a part, which only the code has. A part gets a design name such as payment-gateway, never a class or file name; code-map/ links it as <step>/<part>"),
}).describe("How the code behind it is arranged. It never changes what happens");

const step = z.strictObject({
  id: nodeIdText.describe("Unique in the feature, across steps and groups; used in next: to, calls: to (a group), links (#process:<id>) and ack: after <id>"),
  kind: z.enum(STEP_KINDS).describe("Sets the step's colour and icon"),
  label: text.describe("Short verb phrase, e.g. Check school"),
  does: z.string().optional().describe("One sentence on what happens"),
  in: payloads("What the step receives").optional(),
  out: payloads("What the step hands on").optional(),
  next: next.optional(),
  rules: z.array(z.string()).optional().describe("Business rules the step enforces"),
  map: z.array(z.strictObject({ from: text.describe("Source field or expression"), to: text.describe("Target field") })).optional().describe("Field mappings, from → to"),
  calls: z.array(call).optional().describe("Everything the step calls"),
  pattern: pattern.optional(),
}).describe("A step");

const stepGroup = z.strictObject({
  group: text.describe("The title of the box these steps are drawn in"),
  id: nodeIdText.optional().describe("Unique in the feature, across steps and groups; defaults to the title in kebab-case. Write it so renaming the title keeps links working"),
  description: text.optional().describe("Shown on the box, under its title"),
  in: payloads("What the group receives").optional(),
  out: z
    .record(payloadName, z.union([z.literal("in"), nodeIdText]), { error: "a group's out names where each result comes from: write it as a map, out: { StudentRecord: <step id> }, or { ValidRequest: in } for one of its own in passed through" })
    .optional()
    .describe("What the group returns, and where each result comes from: { Name: <id of the step in this group that puts it out> }, or { Name: in } for one of the group's own in passed through unchanged"),
  next: z.literal("end", { error: "a group can't link to a step or group: put next: on the step inside it that hands on. A group may only say next: end" }).optional().describe("Only `end`: the process stops after this group. Links onward are written on the step inside it that hands on"),
  final: z.boolean().optional().describe("Settled: not to be changed for a while. A final group can be exported to a function of the service with npm run export"),
  parallel: z.boolean().optional().describe("Its steps run side by side, each with the group's in, and the group is done when all have finished. Its steps have no next:, and none takes in what a sibling makes. Only a group can say this"),
  pattern: pattern.optional(),
  steps: z.array(step).min(1, "a group needs at least one step").describe("The steps drawn in this box"),
}).describe("A named group of steps, drawn in one box");

/** Steps in order, alone or in groups: the body of a feature, or of a function. */
const processList = z.array(z.union([step, stepGroup]));

export const FeatureSchema = z.strictObject({
  ...header,
  ...lifecycle,
  kind: z.literal("feature"),
  contract: z.string().regex(/^v(?:0|[1-9]\d*)$/, "must name a contract line, such as v2").optional().describe("The contract line the entry is in: contracts/<line>/. May be left out when the service has one line"),
  summary: text.describe("What the feature does, in a sentence"),
  entry: EntrySchema,
  outcome: outcome.optional(),
  processes: processList.min(1, "a feature needs at least one step").describe("Steps in order; a step or a named group of steps"),
});

/** Keys that older feature files used, by path, and what replaced them. */
export const RENAMED_KEYS: Partial<Record<FileKind, Record<string, string>>> = {
  feature: { api: "Write entry: { http: <operationId> } instead of api.", trigger: "Write entry: { message: <event address> } instead of trigger: { event }.", "entry.fn.visibility": "Remove it: only code of the same service calls an entry function. Other services call the endpoint." },
};

const field = z.strictObject({ name: text.describe("Parameter or result name"), type: text.describe("Its type, as written in code"), description: z.string().optional().describe("A note shown next to it") }).describe("{ name, type, description? }");

export const FunctionSchema = z
  .strictObject({
    ...header,
    kind: z.literal("function"),
    type: z.enum(["function", "util", "class"]).describe("What kind of code it is"),
    visibility: z.enum(["public", "private"], { error: "must be public or private: the library's level already says which platform or service may use it. A service's function takes no visibility" }).optional().describe("Library functions only, and required there. public: anyone who may use the library; private: the library's own code. A service's function is never written with one: only its own service may call it"),
    essential: z.boolean().optional().describe("Everyone should know this one: drawn as a special node everywhere it is used"),
    module: z.string().optional().describe("Import path, if not the library's module"),
    description: text.describe("What it does and when to use it"),
    signature: z.strictObject({ input: z.array(field).describe("Parameters"), output: z.array(field).describe("Results"), throws: z.array(z.string()).optional().describe("Error codes it can throw") }).optional().describe("Inputs, outputs and errors, written here"),
    contract: z.string().optional().describe("<file>#<name>: a signature in a *.contract.yaml next to service.yaml or library.yaml, e.g. shared.contract.yaml#validateUuid"),
    processes: processList.min(1, "a process needs at least one step").optional().describe("What it does, as steps: the same syntax as a feature's processes. Service functions only"),
    final: z.strictObject({
      since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date, YYYY-MM-DD").describe("When it was marked final"),
      fingerprint: z.string().regex(/^[0-9a-f]{16}$/, "must be 16 hex characters; run npm run freeze to write it").describe("Of its content when frozen; npm run check warns when the content no longer matches"),
    }).optional().describe("Settled: not to be changed for a while. Written by npm run export or npm run freeze"),
  })
  .refine((f) => Boolean(f.signature) !== Boolean(f.contract), { message: "a function needs exactly one of `signature` or `contract`", path: ["signature"] });

export const LibrarySchema = z.strictObject({
  ...header,
  ...lifecycle,
  kind: z.literal("library"),
  module: z.string().regex(/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/, "must be a valid package name such as @org/validation").describe("Package name, e.g. @org/validation"),
  owner: text.describe("Team that owns it"),
  repo: z.string().optional().describe("Where the code lives, as host/owner/name[/folder]; the paths in code-map/ of its functions start there. Defaults to its service's or platform's repo"),
  description: text.describe("What the library is for"),
});

export const ResourceSchema = z
  .strictObject({
    ...header,
    ...lifecycle,
    kind: z.literal("resource"),
    type: z.enum(["database", "queue", "topic", "cache", "external"]).describe("What kind of resource; external is a system outside your platforms"),
    broker: z.enum(BROKERS).optional().describe("For queues and topics: what it runs on"),
    detail: z.string().optional().describe("One line shown on the box, e.g. PostgreSQL 16 · table students"),
    owner: z.string().optional().describe("Team or vendor that runs it"),
    url: z.string().optional().describe("External resources: where it lives"),
    ref: ref.optional().describe("External resources: the platform or service it really is, if it is modelled here"),
    events: z.array(ref).optional().describe("For queues and topics: the AsyncAPI channels carried, as event addresses"),
  })
  .refine((r) => r.type !== "external" || r.url || r.ref, { message: "an external resource needs `url` or `ref`", path: ["type"] })
  .refine((r) => !r.broker || r.type === "queue" || r.type === "topic", { message: "only a queue or a topic has a broker", path: ["broker"] });

export const ClientSchema = z.strictObject({
  ...header,
  ...lifecycle,
  kind: z.literal("client"),
  detail: z.string().optional().describe("One line shown on the box, e.g. React SPA · registrar staff"),
  uses: z.array(use).min(1, "a client must use at least one service").describe("Client-facing services it calls"),
});

/** registry.yaml at the root of the architecture folder: the clients and global libraries it loads. */
export const RegistrySchema = z.strictObject({
  apiVersion: header.apiVersion,
  kind: z.literal("registry"),
  clients: lines("client app").optional(),
  libraries: lines("global library").optional(),
});
export type RegistryDoc = z.infer<typeof RegistrySchema>;

export const SCHEMAS = {
  platform: PlatformSchema,
  service: ServiceSchema,
  feature: FeatureSchema,
  function: FunctionSchema,
  library: LibrarySchema,
  resource: ResourceSchema,
  client: ClientSchema,
} as const;

export type FileKind = keyof typeof SCHEMAS;
export type PlatformDoc = z.infer<typeof PlatformSchema>;
export type ServiceDoc = z.infer<typeof ServiceSchema>;
export type FeatureDoc = z.infer<typeof FeatureSchema>;
export type StepDoc = z.infer<typeof step>;
export type CallDoc = NonNullable<StepDoc["calls"]>[number];
export type FunctionDoc = z.infer<typeof FunctionSchema>;
export type LibraryDoc = z.infer<typeof LibrarySchema>;
export type ResourceDoc = z.infer<typeof ResourceSchema>;
export type ClientDoc = z.infer<typeof ClientSchema>;
export type FieldDoc = z.infer<typeof field>;
export type OutcomeDoc = NonNullable<FeatureDoc["outcome"]>;

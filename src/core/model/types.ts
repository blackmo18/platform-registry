import type { Address, EntityKind, ScopeLevel } from "../address";
import type { Broker } from "../brokers";
import type { CodeRef } from "../code-ref";
import type { Layer, Pattern, StyleId } from "../patterns";
import type { FACINGS, STEP_KINDS } from "./schemas";

/** Everything here is plain data, so the model can be cached and sent from server to client as is. */

export type Severity = "error" | "warning";

export interface Diagnostic {
  severity: Severity;
  /** Path relative to the architecture folder. */
  file: string;
  line: number;
  col: number;
  message: string;
  hint?: string;
  /** Groups problems in the UI, e.g. "Missing files". */
  group: "Missing files" | "Invalid files" | "Contracts" | "Versions" | "Consistency";
}

/** A reference that points at nothing, kept so the UI can draw a "missing" node. */
export interface Missing {
  ref: string;
  reason: string;
  expectedFile?: string;
  createCommand?: string;
  didYouMean?: Address;
}

export interface Field {
  name: string;
  type: string;
  rule?: string;
}

export interface SourceRef {
  file: string;
  line: number;
}

interface Base {
  address: Address;
  kind: EntityKind;
  id: string;
  version: string;
  name: string;
  source: SourceRef;
}

export interface Platform extends Base {
  kind: "platform";
  code?: string;
  owner: string;
  repo?: string;
  description: string;
  services: Address[];
  resources: Address[];
  /** Libraries declared in platforms/<p>/libraries/: usable by this platform's services only. */
  libraries: Address[];
}

export interface Use {
  ref: string;
  to: Address | null;
  how?: string;
  /** Declared in service.yaml, or derived from a feature's calls. */
  origin: "declared" | "feature";
  missing?: Missing;
}

/** Who may call a service's endpoints: its own platform, other platforms too, or client apps too. */
export type Facing = (typeof FACINGS)[number];

export interface Service extends Base {
  kind: "service";
  platform: Address;
  code?: string;
  facing: Facing;
  owner: string;
  runtime: string;
  /** How its code is arranged, and the folder of each layer. */
  style?: StyleId;
  layers: Layer[];
  repo?: string;
  provides?: string;
  description: string;
  features: Address[];
  functions: Address[];
  events: Address[];
  /** Resources and libraries declared inside the service folder: usable by its own features only. */
  resources: Address[];
  libraries: Address[];
  uses: Use[];
  /** Contract files in the service folder: OpenAPI, .proto, AsyncAPI. */
  contracts: string[];
}

export interface Operation {
  operationId: string;
  /** The first tag, which the API reference files it under. */
  tag: string;
  method: string;
  path: string;
  auth?: string;
  ok?: string;
  input: Field[];
  output: Field[];
  errors: [string, string][];
  source: SourceRef;
  /** `deprecated: true` in the contract. */
  deprecated?: boolean;
}

/** How a feature is started. One module per protocol in src/core/entry. */
export type Protocol = "http" | "grpc" | "message" | "schedule" | "webhook" | "fn";

/** The function that runs a feature, for code that calls it directly. */
export interface EntryFn {
  name: string;
  /** Which features and functions of its service call it. */
  rows: [string, string][];
}

/**
 * What starts a feature, in a shape every protocol shares, so views never branch on the protocol.
 * Built at link time by the protocol's module from its contract (OpenAPI, .proto, AsyncAPI) or from the feature file.
 */
export interface EntryPoint {
  protocol: Protocol;
  /** As written in the feature file, e.g. "registerStudent" or "SchoolLookup.GetSchool". */
  ref: string;
  /** One line: "POST /students", "rpc SchoolLookup.GetSchool", "consume student.registered", "cron 0 2 * * *". */
  label: string;
  /** Short protocol name for the badge: HTTP, gRPC, Kafka, SQS, Schedule… */
  badge: string;
  rows: [string, string][];
  input: Field[];
  output: Field[];
  errors: [string, string][];
  inputTitle: string;
  outputTitle: string;
  /** Where the fields come from, shown under the Inputs and Outputs boxes. */
  contractNote?: string;
  source?: SourceRef;
  /** A page that shows the whole contract at this entry. */
  reference?: { label: string; href: string };
  /** For a message entry: the event (AsyncAPI channel) it consumes. */
  event?: Address | null;
  /** Set when the entry points at nothing: the contract or the name in it is missing. */
  missing?: Missing;
  /** Whether the caller gets a response back. One-way entries show an Outcome instead. */
  reply: "response" | "none";
  /** Whether the same start can arrive more than once (a redelivered message, a retried call or webhook), so the feature needs an idempotency key. */
  repeats: boolean;
  /** Outcome rows the contract already says, e.g. the SQS dead-letter queue or the 202 status. */
  outcome: [string, string][];
  /** The contract marks the operation, rpc or channel deprecated. */
  deprecated?: boolean;
  /** The contract line it was looked up in, e.g. "v2". */
  line?: string;
  /** Set when the feature can be called directly: `entry.fn`. */
  fn?: EntryFn;
  /** No endpoint: only a direct call to `fn` starts it, so it has no contract line. */
  inProcess?: true;
}

/** What a step's call does to the world. Declared with `effect:` on the call, or guessed. */
export type Effect = "create" | "update" | "delete" | "publish" | "read";

/** One thing a feature does outside itself: publishes, creates, updates or deletes. Reads are left out. */
export interface Emit {
  effect: Exclude<Effect, "read">;
  to: Address;
  /** "publishes student.registered", "updates Roster DB", "creates in Payment Provider". */
  label: string;
  /** Broker, or the target's kind. */
  detail: string;
  /** The steps and calls that do it, for highlighting. */
  calls: { step: string; call: string }[];
}

export type StepKind = (typeof STEP_KINDS)[number];

export interface Call {
  id: string;
  ref: string;
  to: Address | null;
  /** Set when the call starts a group of this process: its id. Then `to` is null. */
  group?: string;
  targetKind?: EntityKind;
  sends?: string;
  gets?: string;
  /**
   * As declared; when absent, Side effects guesses it from the target (required on a service, feature or external
   * system). Not used on a call to a group.
   */
  effect?: Effect;
  /** On a call to a group: start it and go on without waiting. Nothing comes back. */
  async?: boolean;
  /** On a call to a feature of the same service: its process runs directly, not through its endpoint. */
  inProcess?: boolean;
  missing?: Missing;
  line: number;
}

/** What a step or group takes in or hands on: named payloads (checked), or a free-text note (not checked). */
export interface Payload {
  text?: string;
  names?: string[];
}

/**
 * Where each name a step or group takes in comes from, by node id and name: step ids that put it out,
 * `in:<group id>` for a parameter of the group it sits in, or `entry` for the request or message.
 * `unchecked` lists nodes whose in or out is text, so nothing after them can be followed.
 */
export interface DataFlow {
  needs: Record<string, Record<string, string[]>>;
  unchecked: string[];
}

/** A link in the process flow, from a step or group to the step or group that runs next, or from a step to a group it calls. */
export interface Link {
  from: string;
  to: string;
  /** Set when the step calls the group `to`, by this index in its `calls`. The group returns to the step. */
  call?: number;
  when?: string;
  /** The `else` arm of a branch: taken when no condition holds. */
  otherwise?: true;
  /** What goes along the link: as written, or the sender's whole out. */
  pass?: string[];
  /** Left out in the file: the item after the sender in the list. Not drawn. */
  implicit: boolean;
}

/** Shared by steps and groups: the parts of the flow you can link to by id. */
export interface FlowNode {
  id: string;
  in: Payload;
  out: Payload;
  /**
   * As written: links, end, or nothing (the item after it runs next). A branch (`next: when`) gives one
   * link per arm, in order, the `else` arm with `otherwise`.
   */
  next?: { to: string; when?: string; otherwise?: true; pass?: string[]; line: number }[] | "end";
  /** A branch's `on:`: the id of the call of this step whose answer its arms match. */
  on?: string;
  line: number;
}

export interface Step extends FlowNode {
  /**
   * Shown before the label: 1, 2, 3… on the main path, and under the caller for a called group's steps
   * (3.1, 3.2), wherever the group sits in the file. Use `numbered()` to show it with the label.
   */
  number: string;
  /** Place in the file (1, 2, 3…), kept only for old `#process_<n>_<id>` links. */
  position: number;
  kind: StepKind;
  label: string;
  /** Id of the group it is drawn in. */
  group?: string;
  does?: string;
  rules: string[];
  map: [string, string][];
  calls: Call[];
  /** Where it is written, or will be for a draft. */
  code?: CodeRef[];
  pattern?: Pattern;
  /**
   * A branch with no `else`: where the flow goes when no condition holds. The id of the item after it,
   * "end" when nothing follows, or "return" in a called group, which goes back to its caller.
   */
  fallthrough?: string;
  /** For a step with a branch: where file order goes after it (a step or group id, "end", or "return"). */
  inOrder?: string;
}

export interface Group extends FlowNode {
  title: string;
  description?: string;
  code?: CodeRef[];
  pattern?: Pattern;
  /** Settled; may be exported to a function of the service. */
  final: boolean;
  /** Its steps run side by side, each with the group's in; it is done when all have finished. */
  parallel?: boolean;
  /** Where each name of `out` comes from, as written: the id of a step of this group, or `in`. */
  sources: Record<string, string>;
  /**
   * The service function with this group's id, if there is one: `same` when its steps, in and out
   * match, so the group could be replaced by a call to it; otherwise what differs.
   */
  swap?: { fn: Address; same: boolean; differs: string[] };
  /** Step ids, in order. */
  steps: string[];
}

/** Where a version is in its life; see STATUSES in schemas.ts. */
export type Status = "draft" | "current" | "live" | "deprecated" | "archived";

/** One major line of a versioned entity. */
export interface VersionRef {
  /** The address that names this line: the bare address for the current one, else `…@v<n>`. */
  address: Address;
  major: number;
  version: string;
  status: Status;
  sunset?: string;
}

/** What every versioned entity (feature, resource, library, client) knows about its own line. */
export interface Lifecycle {
  major: number;
  status: Status;
  sunset?: string;
  /** Every line of this entity, oldest first, this one included. */
  versions: VersionRef[];
}

export interface Feature extends Base, Lifecycle {
  kind: "feature";
  platform: Address;
  service: Address;
  summary: string;
  code?: CodeRef[];
  /** Where its tests are: `<feature>@v<n>#tests` in code-map/. */
  tests?: CodeRef[];
  entry: EntryPoint;
  /** How a one-way trigger is acknowledged, retried and dead-lettered: the contract's rows with the feature's `outcome:` on top. Null when the entry replies and nothing is declared. */
  outcome: [string, string][] | null;
  emits: Emit[];
  input: Field[];
  output: Field[];
  errors: [string, string][];
  groups: Group[];
  steps: Step[];
  /** Every link of the process, written or implied, worked out from steps' and groups' next. */
  flow: Link[];
  /** Where each step's and group's in comes from; worked out from in/out. */
  dataflow: DataFlow;
}

export interface FunctionEntity extends Base {
  kind: "function";
  /** The service or library that owns the function. */
  owner: Address;
  type: "function" | "util" | "class";
  /** Library functions only. A service's function has none: only its own service may call it. */
  visibility?: "public" | "private";
  essential: boolean;
  module?: string;
  description: string;
  code?: CodeRef[];
  signature: { input: Field[]; output: Field[]; throws: string[] };
  /** Steps that call it: in a feature, or in another function's process. */
  usedBy: { from: Address; step: string }[];
  /** Its process, when it has one: the same shape as a feature's. Empty for a signature-only function. */
  groups: Group[];
  steps: Step[];
  flow: Link[];
  /** Where each step's and group's in comes from; worked out from in/out. */
  dataflow: DataFlow;
  emits: Address[];
  /** Of its content now (without final and version); what npm run freeze writes. */
  fingerprint: string;
  /** Marked final: since when, and whether its content changed since. */
  final?: { since: string; fingerprint: string; changed: boolean };
}

export interface Library extends Base, Lifecycle {
  kind: "library";
  /** Where it is declared, which sets who may use it. */
  level: ScopeLevel;
  /** The platform or service it belongs to; null for a global library. */
  scope: Address | null;
  module: string;
  owner: string;
  repo?: string;
  description: string;
  functions: Address[];
}

export interface Resource extends Base, Lifecycle {
  kind: "resource";
  platform: Address;
  /** Set when declared inside a service folder: only that service may use it. */
  service?: Address;
  type: ResourceType;
  broker?: Broker;
  detail?: string;
  owner?: string;
  url?: string;
  ref?: Address | null;
  events: Address[];
}

export interface Client extends Base, Lifecycle {
  kind: "client";
  detail?: string;
  uses: Use[];
}

export type ResourceType = "database" | "queue" | "topic" | "cache" | "external";
export type { Broker };

/** A channel in a service's asyncapi.yaml: one kind of message, on one topic or queue. */
export interface EventEntity extends Base {
  kind: "event";
  service: Address;
  description?: string;
  fields: Field[];
  /** The topic or queue name. */
  channel: string;
  /** From the channel's bindings or its server's protocol. */
  broker?: Broker;
  /** Messages the channel carries, by name. */
  messages: string[];
  /** AsyncAPI operations of the owning service on this channel. */
  sends: boolean;
  receives: boolean;
  /** Outcome rows a consumer starts from, from the channel's bindings. */
  delivery: [string, string][];
  /** Every message on the channel is deprecated in the contract. */
  deprecated?: boolean;
  /** The contract line it is declared in. */
  major: number;
}

export type Entity = Platform | Service | Feature | FunctionEntity | Library | Resource | Client | EventEntity;

export interface Model {
  entities: Record<Address, Entity>;
  platforms: Address[];
  libraries: Address[];
  clients: Address[];
  diagnostics: Diagnostic[];
  /** True when the server kept the last good model because the files on disk have errors. */
  stale: boolean;
}

export type EntityOf<K extends Entity["kind"]> = Extract<Entity, { kind: K }>;

/** A step's number and label as shown: "3. Add school details", "3.1 Resolve school". */
export const numbered = (st: Pick<Step, "number" | "label">) => `${st.number}${st.number.includes(".") ? "" : "."} ${st.label}`;

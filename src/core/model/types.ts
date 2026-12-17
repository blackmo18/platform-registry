import type { Address, EntityKind } from "../address";
import type { STEP_KINDS } from "./schemas";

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
  group: "Missing files" | "Invalid files" | "Contracts" | "Consistency";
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
}

export interface Use {
  ref: string;
  to: Address | null;
  how?: string;
  /** Declared in service.yaml, or derived from a feature's calls. */
  origin: "declared" | "feature";
  missing?: Missing;
}

export interface Service extends Base {
  kind: "service";
  platform: Address;
  code?: string;
  facing: "client" | "internal";
  owner: string;
  runtime: string;
  repo?: string;
  provides?: string;
  description: string;
  features: Address[];
  functions: Address[];
  events: Address[];
  uses: Use[];
  contractFile?: string;
}

export interface Operation {
  operationId: string;
  method: string;
  path: string;
  auth?: string;
  ok?: string;
  input: Field[];
  output: Field[];
  errors: [string, string][];
  source: SourceRef;
}

export type StepKind = (typeof STEP_KINDS)[number];

export interface Call {
  id: string;
  ref: string;
  to: Address | null;
  targetKind?: EntityKind;
  sends?: string;
  gets?: string;
  missing?: Missing;
  line: number;
}

export interface Step {
  id: string;
  number: number;
  kind: StepKind;
  label: string;
  does?: string;
  in?: string;
  out?: string;
  rules: string[];
  map: [string, string][];
  calls: Call[];
}

export interface Feature extends Base {
  kind: "feature";
  platform: Address;
  service: Address;
  summary: string;
  apiRef?: string;
  operation: Operation | null;
  trigger?: { ref: string; event: Address | null; missing?: Missing };
  input: Field[];
  output: Field[];
  errors: [string, string][];
  steps: Step[];
}

export interface FunctionEntity extends Base {
  kind: "function";
  /** The service or library that owns the function. */
  owner: Address;
  type: "function" | "util" | "class";
  visibility: "public" | "internal" | "private";
  essential: boolean;
  module?: string;
  description: string;
  signature: { input: Field[]; output: Field[]; throws: string[] };
  usedBy: { feature: Address; step: string }[];
}

export interface Library extends Base {
  kind: "library";
  module: string;
  owner: string;
  description: string;
  functions: Address[];
}

export interface Resource extends Base {
  kind: "resource";
  platform: Address;
  type: "database" | "queue" | "cache" | "external";
  detail?: string;
  owner?: string;
  url?: string;
  ref?: Address | null;
  events: Address[];
}

export interface Client extends Base {
  kind: "client";
  detail?: string;
  uses: Use[];
}

export interface EventEntity extends Base {
  kind: "event";
  service: Address;
  description?: string;
  fields: Field[];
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

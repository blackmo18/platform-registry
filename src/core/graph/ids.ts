import type { Address } from "../address";

/**
 * Node ids, the only place they are made. They are built from declared ids, never from positions,
 * so reordering steps or files never breaks a link like `…/feature/enroll#process:lookup`.
 */
export const nodeId = {
  platform: (p: string) => `platform:${p}`,
  service: (a: Address) => `service:${a}`,
  feature: (id: string) => `feature:${id}`,
  client: (id: string) => `client:${id}`,
  library: (a: Address) => `library:${a.replace(/^lib\//, "")}`,
  fn: (a: Address) => `fn:${a}`,
  dep: (a: Address) => `dep:${a}`,
  event: (a: Address) => `event:${a}`,
  missing: (ref: string) => `missing:${ref}`,
  group: (name: string) => `group:${name}`,
  process: (stepId: string) => `process:${stepId}`,
  call: (stepId: string, callId: string) => `call:${stepId}:${callId}`,
  /** The one card on a feature page for a dependency its steps use, however many times. */
  uses: (target: string) => `uses:${target}`,
  api: "api",
  input: "input",
  output: "output",
  apiEndpoint: "api:endpoint",
  /** The function that runs the feature, next to it. */
  apiFn: "api:fn",
  /** A feature or function that calls it. */
  caller: (a: Address) => `caller:${a}`,
  apiErrors: "api:errors",
  apiOutcome: "api:outcome",
  apiEmits: "api:emits",
  inputFields: "input:fields",
  outputFields: "output:fields",
  inputField: (name: string) => `input:${name}`,
  outputField: (name: string) => `output:${name}`,
} as const;

/** The type part of a node id: "process" for "process:lookup". */
export const idType = (id: string) => id.split(":")[0];

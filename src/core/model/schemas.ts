import { z } from "zod";
import { ID_PATTERN, RESERVED_IDS } from "../address";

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
  apiVersion: z.literal(API_VERSION, { error: `apiVersion must be "${API_VERSION}"` }),
  id,
  version: semver,
  name: text,
};

const use = z.strictObject({ to: ref, how: z.string().optional() });

export const PlatformSchema = z.strictObject({
  ...header,
  kind: z.literal("platform"),
  code: z.string().optional(),
  owner: text,
  repo: z.string().optional(),
  description: text,
});

export const ServiceSchema = z.strictObject({
  ...header,
  kind: z.literal("service"),
  code: z.string().optional(),
  facing: z.enum(["client", "internal"]),
  owner: text,
  runtime: text,
  repo: z.string().optional(),
  provides: z.string().optional(),
  description: text,
  uses: z.array(use).optional(),
});

export const STEP_KINDS = ["validation", "transform", "processing", "integration", "persistence", "messaging", "response"] as const;

const call = z.strictObject({
  id: id.optional().describe("Defaults to the last segment of `to`"),
  to: ref,
  sends: z.string().optional(),
  gets: z.string().optional(),
});

const step = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, "step ids use lower-case letters, digits, - or _"),
  kind: z.enum(STEP_KINDS),
  label: text,
  does: z.string().optional(),
  in: z.string().optional(),
  out: z.string().optional(),
  rules: z.array(z.string()).optional(),
  map: z.array(z.strictObject({ from: text, to: text })).optional(),
  calls: z.array(call).optional(),
});

export const FeatureSchema = z
  .strictObject({
    ...header,
    kind: z.literal("feature"),
    summary: text,
    api: z.string().optional().describe("operationId in the service's api.openapi.yaml"),
    trigger: z.strictObject({ event: ref }).optional(),
    steps: z.array(step).min(1, "a feature needs at least one step"),
  })
  .refine((f) => Boolean(f.api) !== Boolean(f.trigger), { message: "a feature needs exactly one of `api` or `trigger`", path: ["api"] });

const field = z.strictObject({ name: text, type: text, description: z.string().optional() });

export const FunctionSchema = z
  .strictObject({
    ...header,
    kind: z.literal("function"),
    type: z.enum(["function", "util", "class"]),
    visibility: z.enum(["public", "internal", "private"]),
    essential: z.boolean().optional(),
    module: z.string().optional(),
    description: text,
    signature: z.strictObject({ input: z.array(field), output: z.array(field), throws: z.array(z.string()).optional() }).optional(),
    contract: z.string().optional().describe("file#name of a signature in a separate contract file, relative to this file"),
  })
  .refine((f) => Boolean(f.signature) !== Boolean(f.contract), { message: "a function needs exactly one of `signature` or `contract`", path: ["signature"] });

export const LibrarySchema = z.strictObject({
  ...header,
  kind: z.literal("library"),
  module: z.string().regex(/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/, "must be a valid package name such as @org/validation"),
  owner: text,
  description: text,
});

export const ResourceSchema = z
  .strictObject({
    ...header,
    kind: z.literal("resource"),
    type: z.enum(["database", "queue", "cache", "external"]),
    detail: z.string().optional(),
    owner: z.string().optional(),
    url: z.string().optional(),
    ref: ref.optional(),
    events: z.array(ref).optional().describe("For queues: the event schemas carried"),
  })
  .refine((r) => r.type !== "external" || r.url || r.ref, { message: "an external resource needs `url` or `ref`", path: ["type"] });

export const ClientSchema = z.strictObject({
  ...header,
  kind: z.literal("client"),
  detail: z.string().optional(),
  uses: z.array(use).min(1, "a client must use at least one service"),
});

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
export type StepDoc = FeatureDoc["steps"][number];
export type CallDoc = NonNullable<StepDoc["calls"]>[number];
export type FunctionDoc = z.infer<typeof FunctionSchema>;
export type LibraryDoc = z.infer<typeof LibrarySchema>;
export type ResourceDoc = z.infer<typeof ResourceSchema>;
export type ClientDoc = z.infer<typeof ClientSchema>;
export type FieldDoc = z.infer<typeof field>;

import type { z } from "zod";
import type { Address, EntityKind } from "../address";
import type { ApiContract, GrpcContract } from "../contracts/types";
import type { Diagnostic, Entity, EntryPoint, Missing, Protocol } from "../model/types";

export type Loc = { file: string; line: number; col: number };
export type Report = (d: Omit<Diagnostic, "severity" | "group"> & Partial<Pick<Diagnostic, "severity" | "group">>) => void;

/** Contracts that entries look names up in, per contract line: keyed `<service>@v<n>`. */
export interface Contracts {
  openapi: Map<string, { file: string; contract: ApiContract | null }>;
  /** Every .proto file of a line, merged. */
  grpc: Map<string, { files: string[]; contract: GrpcContract }>;
}

export interface ResolveContext {
  feature: Address;
  service: Address;
  /** The contract line the entry is in: `<service>@v<n>`, and its folder, `contracts/v<n>`. */
  contract: string;
  contractDir: string;
  /** The feature file, and where `entry.<protocol>` sits in it. */
  file: string;
  at: Loc;
  entities: Readonly<Record<Address, Entity>>;
  contracts: Contracts;
  /** Resolves a reference from the feature's scope, reporting it when missing. */
  resolve(ref: string, allowed: EntityKind[], what: string): { to: Address | null; missing?: Missing };
  report: Report;
}

export interface ModelContext {
  entities: Readonly<Record<Address, Entity>>;
  contracts: Contracts;
  report: Report;
}

/**
 * One way a feature can be started. Add a protocol by writing one of these and listing it in ./index.ts:
 * the schema, linking and every view pick it up from there.
 */
export interface EntryKind<V, P extends Protocol = Protocol> {
  protocol: P;
  /** The value under `entry.<protocol>` in a feature file. */
  schema: z.ZodType<V>;
  /** Shown in the feature template and the migration hints. */
  example: string;
  /** Link time: looks the value up in its contract and reports what is missing. */
  resolve(value: V, ctx: ResolveContext): EntryPoint;
  /** After every feature is linked: details that need the whole model, e.g. who publishes a message. */
  complete?(entry: EntryPoint, feature: Address, ctx: ModelContext): EntryPoint;
  /** Contract items that no feature starts from, e.g. an rpc nobody implements. `used` holds "<service>#<ref>". */
  unused?(used: ReadonlySet<string>, ctx: ModelContext): void;
}

/** "school/roster" for a single line's key, "school/roster (contract line v2)" once a service has several. */
export const lineLabel = (key: string, keys: Iterable<string>) => {
  const [service, line] = key.split("@");
  return [...keys].filter((k) => k.startsWith(`${service}@`)).length > 1 ? `${service} (contract line ${line})` : service;
};

/** The parts of an EntryPoint every protocol fills the same way when its contract is missing. */
export const unresolved = (protocol: Protocol, ref: string, badge: string, label: string, missing: Missing): EntryPoint => ({
  protocol, ref, badge, label, missing, rows: [], input: [], output: [], errors: [], inputTitle: "Inputs", outputTitle: "Outputs", reply: "none", repeats: false, outcome: [],
});

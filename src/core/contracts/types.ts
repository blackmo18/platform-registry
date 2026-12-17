import type { Diagnostic, Field, Operation } from "../model/types";

/**
 * A contract adapter turns one contract file into plain data the model can link to.
 * Add a new contract format (gRPC, AsyncAPI, …) by writing one adapter and registering it in ./index.ts.
 */
export interface ContractAdapter<T> {
  /** Parses one file. Must never throw: problems are returned as diagnostics. */
  parse(source: string, file: string): Promise<{ value: T | null; diagnostics: Diagnostic[] }>;
}

export interface ApiContract {
  operations: Record<string, Operation>;
}

export interface EventContract {
  title: string;
  description?: string;
  fields: Field[];
  line: number;
}

export interface Signature {
  input: Field[];
  output: Field[];
  throws: string[];
}

export interface SignatureContract {
  signatures: Record<string, Signature & { line: number }>;
}

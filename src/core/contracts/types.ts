import type { Diagnostic, Field, Operation } from "../model/types";

/**
 * A contract adapter turns one contract file into plain data the model can link to.
 * Add a new contract format (GraphQL, …) by writing one adapter and registering it in ./index.ts.
 */
export interface ContractAdapter<T> {
  /** Parses one file. Must never throw: problems are returned as diagnostics. */
  parse(source: string, file: string): Promise<{ value: T | null; diagnostics: Diagnostic[] }>;
}

export interface ApiContract {
  operations: Record<string, Operation>;
  /** OpenAPI 3.1 `webhooks:`, calls this service makes to its subscribers. Keyed by name. */
  webhooks: Record<string, Webhook>;
}

export interface Webhook {
  name: string;
  method: string;
  description?: string;
  /** The payload sent to subscribers. */
  fields: Field[];
  line: number;
}

/** One rpc method from a .proto file. Keyed by "Service.Method". */
export interface Rpc {
  service: string;
  method: string;
  /** With the package: "school.v1.SchoolLookup.GetSchool". */
  fullName: string;
  request: string;
  response: string;
  input: Field[];
  output: Field[];
  clientStream: boolean;
  serverStream: boolean;
  description?: string;
  /** `option deprecated = true;` on the rpc. */
  deprecated?: boolean;
  file: string;
  line: number;
}

export interface GrpcContract {
  package?: string;
  rpcs: Record<string, Rpc>;
}

/** One channel from an asyncapi.yaml. Keyed by the channel id, which becomes the event id. */
export interface Channel {
  id: string;
  address: string;
  title?: string;
  description?: string;
  /** The AsyncAPI binding or server protocol, as written: kafka, sqs, sns, amqp, googlepubsub, ws… */
  protocol?: string;
  messages: string[];
  fields: Field[];
  sends: boolean;
  receives: boolean;
  /** Outcome rows the bindings give: retries, dead-letter queue, consumer group. */
  delivery: [string, string][];
  /** Every message on the channel says `deprecated: true`. */
  deprecated?: boolean;
  line: number;
}

export interface AsyncApiContract {
  channels: Record<string, Channel>;
}

export interface Signature {
  input: Field[];
  output: Field[];
  throws: string[];
}

export interface SignatureContract {
  signatures: Record<string, Signature & { line: number }>;
}

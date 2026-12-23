import { z } from "zod";
import type { Protocol } from "../model/types";
import { call } from "./call";
import { grpc } from "./grpc";
import { http } from "./http";
import { message } from "./message";
import { schedule } from "./schedule";
import { webhook } from "./webhook";
import type { EntryKind } from "./types";

export type { Contracts, EntryKind, ModelContext, ResolveContext } from "./types";

/** Every way a feature can start. To add one, write a module like ./grpc.ts and list it here. */
export const ENTRY_KINDS = { http, grpc, message, schedule, webhook, call } satisfies { [P in Protocol]: { protocol: P } & Pick<EntryKind<unknown>, "example" | "complete" | "unused"> };

export const EntrySchema = z
  .strictObject({ http: http.schema.optional(), grpc: grpc.schema.optional(), message: message.schema.optional(), schedule: schedule.schema.optional(), webhook: webhook.schema.optional(), call: call.schema.optional() })
  .refine((e) => Object.values(e).filter((v) => v !== undefined).length === 1, { message: `needs exactly one of ${Object.keys(ENTRY_KINDS).map((k) => `\`${k}\``).join(", ")}` })
  .describe("How the feature is started: exactly one of http, grpc, message, schedule, webhook, or call for a feature with no endpoint");

export type EntryDoc = z.infer<typeof EntrySchema>;

/** The protocol a parsed entry uses: the one key it holds. */
export const protocolOf = (e: EntryDoc) => (Object.keys(e) as Protocol[]).find((k) => e[k] !== undefined)!;

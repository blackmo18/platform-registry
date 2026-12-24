import { z } from "zod";
import type { Protocol } from "../model/types";
import { fn } from "./fn";
import { grpc } from "./grpc";
import { http } from "./http";
import { message } from "./message";
import { schedule } from "./schedule";
import { webhook } from "./webhook";
import type { EntryKind } from "./types";

export { entryFn, functionNameFor } from "./fn";
export type { Contracts, EntryKind, ModelContext, ResolveContext } from "./types";

/** Every way a feature can start. To add one, write a module like ./grpc.ts and list it here. */
export const ENTRY_KINDS = { http, grpc, message, schedule, webhook, fn } satisfies { [P in Protocol]: { protocol: P } & Pick<EntryKind<unknown>, "example" | "complete" | "unused"> };

const ways = Object.keys(ENTRY_KINDS).filter((k) => k !== "fn").map((k) => `\`${k}\``).join(", ");

export const EntrySchema = z
  .strictObject({ http: http.schema.optional(), grpc: grpc.schema.optional(), message: message.schema.optional(), schedule: schedule.schema.optional(), webhook: webhook.schema.optional(), fn: fn.schema.optional() })
  .superRefine((e, ctx) => {
    const used = Object.entries(e).filter(([k, v]) => k !== "fn" && v !== undefined).map(([k]) => k);
    if (used.length > 1 || (!used.length && !e.fn))
      ctx.addIssue({ code: "custom", message: `needs exactly one of ${ways}, or \`fn\` alone for a feature with no endpoint (\`fn\` may also sit next to one of them)` });
    if (!e.fn) return;
    for (const k of ["input", "output", "throws"] as const) {
      if (used.length && e.fn[k]) ctx.addIssue({ code: "custom", path: ["fn", k], message: `is not written next to \`${used[0]}\`: the function takes and returns what that entry says. Remove it; to reshape the input, add a step` });
      if (!used.length && k !== "throws" && !e.fn[k]) ctx.addIssue({ code: "custom", path: ["fn"], message: `needs \`${k}\`: with no endpoint there is no contract to read it from` });
    }
  })
  .describe("How the feature is started: one of http, grpc, message, schedule, webhook, and optionally fn, the function code of the same service calls directly. fn alone is a feature with no endpoint");

export type EntryDoc = z.infer<typeof EntrySchema>;

/** The protocol a parsed entry uses; `fn` when it has no other way in. */
export const protocolOf = (e: EntryDoc): Protocol => (Object.keys(e) as Protocol[]).find((k) => k !== "fn" && e[k] !== undefined) ?? "fn";

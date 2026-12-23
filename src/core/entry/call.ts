import { z } from "zod";
import type { EntryKind } from "./types";

const text = z.string().min(1, "must not be empty");
const field = z.strictObject({ name: text.describe("Parameter or result name"), type: text.describe("Its type, as written in code"), description: z.string().optional().describe("A note shown next to it") }).describe("{ name, type, description? }");

const value = z
  .strictObject({
    input: z.array(field).describe("What the caller passes"),
    output: z.array(field).describe("What the caller gets back"),
    throws: z.array(text).optional().describe("Error codes the caller can get"),
  })
  .describe("Started by a call from a feature or function of its own service, with no endpoint. It has no contract file, so what goes in and out is written here");

/**
 * `entry: { call: { input, output, throws? } }`: a feature with no way in from outside. Other features and
 * functions of its service run it in-process, as a controller calls a service in MVC.
 */
export const call: EntryKind<z.infer<typeof value>, "call"> = {
  protocol: "call",
  schema: value,
  example: "call: { input: [{ name: id, type: string }], output: [{ name: student, type: Student }] }",
  resolve(v, ctx) {
    const id = ctx.feature.split("/").pop()!.replace(/@v\d+$/, "");
    return {
      protocol: "call", ref: id, badge: "In-process", label: `${id}(${v.input.map((x) => x.name).join(", ")})`, inProcess: true,
      rows: [["Reached by", `calls inside ${ctx.service} only`]],
      input: v.input.map((x) => ({ name: x.name, type: x.type, rule: x.description })),
      output: v.output.map((x) => ({ name: x.name, type: x.type, rule: x.description })),
      errors: (v.throws ?? []).map((t) => [t, ""]),
      inputTitle: "Parameters", outputTitle: "Returns", contractNote: "Written in the feature's entry: it has no endpoint, so no contract.",
      source: { file: ctx.at.file, line: ctx.at.line }, reply: "response", repeats: false, outcome: [],
    };
  },
  /** Who runs it is known once every step is linked. */
  complete(entry, feature, { entities }) {
    const callers = Object.values(entities).filter((e) => (e.kind === "feature" || e.kind === "function") && e.steps.some((st) => st.calls.some((c) => c.to === feature)));
    return { ...entry, rows: [...entry.rows, ["Called by", callers.map((e) => e.name).join(", ") || "nothing yet"]] };
  },
};

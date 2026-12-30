import { z } from "zod";
import type { EntryFn } from "../model/types";
import type { EntryKind } from "./types";

const text = z.string().min(1, "must not be empty");
const field = z.strictObject({ name: text.describe("Parameter or result name"), type: text.describe("Its type, as written in code"), description: z.string().optional().describe("A note shown next to it") }).describe("{ name, type, description? }");

/**
 * A function's name as its own language writes it: findStudent, Repo::find, (*Repo).Find, valid?, find-student.
 * Only what no name has is refused: a space, a digit in front, the call's brackets behind it, or a file path with #.
 */
const FN_NAME = /^(?!\d)(?!.*\/.*#)\S*[^\s().,:;]$/;

const value = z
  .strictObject({
    name: z.string().regex(FN_NAME, "must be only the function's name as its language writes it, such as findStudent, Repo::find or (*Repo).Find: no spaces, no () behind it, no file path").describe("The function's name, as its language writes it"),
    input: z.array(field).optional().describe("What the caller passes. Only without an endpoint: with one, the contract says it"),
    output: z.array(field).optional().describe("What the caller gets back. Only without an endpoint"),
    throws: z.array(text).optional().describe("Error codes the caller can get. Only without an endpoint"),
  })
  .describe("The function that runs the feature, for code of its own service, which calls it directly instead of over the network. Optional next to an endpoint; on its own, the feature has no endpoint");

export type FnDoc = z.infer<typeof value>;

/** A name to start from: find-student → findStudent. */
export const functionNameFor = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()).replace(/^\d/, "run$&");

export const entryFn = (v: FnDoc): EntryFn => ({ name: v.name, rows: [] });

/**
 * `entry: { fn: { name, … } }`: the entry function, the way in for code of the same service. Next to a protocol it adds a direct way in
 * (link.ts puts it on that protocol's EntryPoint); this module is the entry of a feature that has only `fn`.
 */
export const fn: EntryKind<FnDoc, "fn"> = {
  protocol: "fn",
  schema: value,
  example: "fn: { name: findStudent, input: [{ name: id, type: string }], output: [{ name: student, type: Student }] }",
  resolve(v, ctx) {
    const fields = (list: FnDoc["input"]) => (list ?? []).map((x) => ({ name: x.name, type: x.type, rule: x.description }));
    return {
      protocol: "fn", ref: v.name, badge: "Function", label: `${v.name}(${(v.input ?? []).map((x) => x.name).join(", ")})`, inProcess: true,
      rows: [], input: fields(v.input), output: fields(v.output), errors: (v.throws ?? []).map((t) => [t, ""]),
      inputTitle: "Parameters", outputTitle: "Returns", contractNote: "Written in the feature's entry: it has no endpoint, so no contract.",
      source: { file: ctx.at.file, line: ctx.at.line }, reply: "response", repeats: false, outcome: [],
    };
  },
};

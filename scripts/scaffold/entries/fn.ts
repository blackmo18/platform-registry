import { step, type EntryContext, type EntryPlan } from "./types";

/** `--entry fn`: a function and no endpoint, so no contract; other features and functions of the service run it. */
export const fn = async (_detail: string | undefined, ctx: EntryContext): Promise<EntryPlan> => ({
  entry: {
    fn: {
      name: ctx.feature.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), visibility: "private",
      input: [{ name: "query", type: "Query" }], output: [{ name: "result", type: "Result" }],
    },
  },
  processes: [{ ...step("run", "processing", "Do the work", "What the code calling this feature needs."), in: ["Query"], out: ["Result"] }],
});

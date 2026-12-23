import { step, type EntryPlan } from "./types";

/** `--entry call`: no endpoint and no contract; other features and functions of the service run it. */
export const call = async (): Promise<EntryPlan> => ({
  entry: { call: { input: [{ name: "query", type: "Query" }], output: [{ name: "result", type: "Result" }] } },
  processes: [{ ...step("run", "processing", "Do the work", "What the features calling this one share."), in: ["Query"], out: ["Result"] }],
});

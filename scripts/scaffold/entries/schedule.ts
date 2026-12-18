import { ENTRY_KINDS } from "../../../src/core/entry";
import { ScaffoldError } from "../workspace";
import { step, type EntryPlan } from "./types";

function plan(value: Record<string, string>): EntryPlan {
  const checked = ENTRY_KINDS.schedule.schema.safeParse(value);
  if (!checked.success) throw new ScaffoldError(`Bad schedule: ${checked.error.issues.map((i) => i.message).join("; ")}.`);
  return {
    entry: { schedule: value },
    outcome: { retry: { attempts: 2, backoff: "10m" }, overlap: "skip" },
    processes: [step("run-job", "processing", "Run job", "Does the scheduled work.")],
  };
}

export const cron = (expression: string | undefined): EntryPlan => plan({ cron: expression || "0 2 * * *", timezone: "UTC" });

export const every = (interval: string | undefined): EntryPlan => plan({ every: interval || "15m" });

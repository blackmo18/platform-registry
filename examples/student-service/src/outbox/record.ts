import type { OutboxDeps, Result, Retry } from "./types";

const FIRST_DELAY_SECONDS = 5;
const MAX_DELAY_SECONDS = 900;
const MAX_ATTEMPTS = 20;

/** Removes what was sent and plans the next try for the rest. A crash before this sends the rows again. */
export async function recordResults(results: Result[], { outbox, logError }: Pick<OutboxDeps, "outbox" | "logError">): Promise<void> {
  const sent = results.filter((r) => r.state === "sent").map((r) => r.row.id);
  const retries = results.filter((r) => r.state !== "sent").map(toRetry);
  if (sent.length) await outbox.remove(sent);
  if (retries.length) await outbox.planRetries(retries);
  for (const r of results)
    if (r.state === "failed" && r.row.attempts + 1 >= MAX_ATTEMPTS)
      logError(`outbox row ${r.row.id} for ${r.row.channel} failed ${MAX_ATTEMPTS} times and is not tried again`, new Error(r.error));
}

function toRetry(result: Result): Retry {
  const { id, attempts } = result.row;
  if (result.state !== "failed") return { id, attempts, delaySeconds: 0, error: null, failed: false };
  return {
    id,
    attempts: attempts + 1,
    delaySeconds: Math.min(FIRST_DELAY_SECONDS * 2 ** attempts, MAX_DELAY_SECONDS),
    error: result.error,
    failed: attempts + 1 >= MAX_ATTEMPTS,
  };
}

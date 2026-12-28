import { recordResults } from "./record";
import { sendRows } from "./send";
import type { OutboxDeps, OutboxRow } from "./types";

const BATCH = 100;
const CLAIM_SECONDS = 60;
const SEND_MS = 45_000;

/** Every 5 seconds (publishOutbox). The scheduler skips a run while the last one is still going. */
export async function publishOutbox(deps: OutboxDeps): Promise<void> {
  // Counted from before the claim, so a slow claim can't make sending outlast it.
  const stopAt = deps.clock() + SEND_MS;
  const rows = await claimRows(deps);
  if (rows.length) await recordResults(await sendRows(rows, stopAt, deps), deps);
}

export function claimRows({ outbox }: Pick<OutboxDeps, "outbox">): Promise<OutboxRow[]> {
  return outbox.claim(BATCH, CLAIM_SECONDS);
}

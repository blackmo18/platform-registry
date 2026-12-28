import type { Message, OutboxDeps, OutboxRow, Result } from "./types";

const TIMEOUT_MS = 5_000;

type Row<C extends Message["channel"]> = Extract<OutboxRow, { channel: C }>;
type Clock = Pick<OutboxDeps, "clock">;

/** Sends the claimed rows, the channels side by side, and waits for all of them. Nothing new starts after `stopAt`. */
export async function sendRows(rows: OutboxRow[], stopAt: number, deps: OutboxDeps): Promise<Result[]> {
  const results = await Promise.all([
    sendStudentRegistered(rows, stopAt, deps),
    sendStudentChanged(rows, stopAt, deps),
    sendRegistrationNotice(rows, stopAt, deps),
  ]);
  return results.flat();
}

export function sendStudentRegistered(rows: OutboxRow[], stopAt: number, deps: Clock & Pick<OutboxDeps, "studentEvents">): Promise<Result[]> {
  return sendEach(rows, "student-events", stopAt, deps, (row) => deps.studentEvents.publish(row.payload));
}

export function sendStudentChanged(rows: OutboxRow[], stopAt: number, deps: Clock & Pick<OutboxDeps, "notificationsTopic">): Promise<Result[]> {
  return sendEach(rows, "student-changed", stopAt, deps, (row) => deps.notificationsTopic.publish(row.payload));
}

export function sendRegistrationNotice(rows: OutboxRow[], stopAt: number, deps: Clock & Pick<OutboxDeps, "registrationNotice">): Promise<Result[]> {
  return sendEach(rows, "registration-notice", stopAt, deps, (row) => deps.registrationNotice.post(row.payload));
}

/** Side by side, so a channel that never answers takes 5 s and not 5 s a row. One row failing doesn't stop another. */
function sendEach<C extends Message["channel"]>(rows: OutboxRow[], channel: C, stopAt: number, { clock }: Clock, send: (row: Row<C>) => Promise<void>): Promise<Result[]> {
  const mine = rows.filter((row): row is Row<C> => row.channel === channel);
  return Promise.all(
    mine.map(async (row): Promise<Result> => {
      if (clock() >= stopAt) return { row, state: "not tried" };
      try {
        await withTimeout(() => send(row));
        return { row, state: "sent" };
      } catch (error) {
        return { row, state: "failed", error: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
}

async function withTimeout(run: () => Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("no answer in 5 s")), TIMEOUT_MS);
  });
  try {
    await Promise.race([run(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

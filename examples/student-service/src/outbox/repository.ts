import type { OutboxRow, OutboxStore, Retry } from "./types";

export type Sql = (text: string, values: unknown[]) => Promise<unknown[]>;

/** Table outbox (sql/outbox.sql). Every time is the database's, so servers with different clocks agree on a claim. */
export class OutboxRepository implements OutboxStore {
  constructor(private readonly sql: Sql) {}

  async claim(limit: number, seconds: number): Promise<OutboxRow[]> {
    const rows = await this.sql(
      `UPDATE outbox SET claimed_until = now() + make_interval(secs => $2)
       WHERE id IN (
         SELECT id FROM outbox
         WHERE NOT failed AND next_try_at <= now() AND (claimed_until IS NULL OR claimed_until <= now())
         ORDER BY next_try_at LIMIT $1 FOR UPDATE SKIP LOCKED)
       RETURNING id, channel, payload, attempts`,
      [limit, seconds],
    );
    return rows as OutboxRow[];
  }

  async remove(ids: string[]): Promise<void> {
    await this.sql("DELETE FROM outbox WHERE id = ANY($1::uuid[])", [ids]);
  }

  async planRetries(retries: Retry[]): Promise<void> {
    await this.sql(
      `UPDATE outbox SET claimed_until = NULL, attempts = r.attempts, failed = r.failed,
         next_try_at = now() + make_interval(secs => r."delaySeconds"), last_error = coalesce(r.error, last_error)
       FROM jsonb_to_recordset($1::jsonb) AS r(id uuid, attempts integer, "delaySeconds" integer, error text, failed boolean)
       WHERE outbox.id = r.id`,
      [JSON.stringify(retries)],
    );
  }
}

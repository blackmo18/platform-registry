import type { Deps as RegisterDeps } from "../register/types";

type Channels = Pick<RegisterDeps, "studentEvents" | "notificationsTopic" | "registrationNotice">;

/** What one channel is to be told, exactly as it goes out. */
export type Message =
  | { channel: "student-events"; payload: Parameters<Channels["studentEvents"]["publish"]>[0] }
  | { channel: "student-changed"; payload: Parameters<Channels["notificationsTopic"]["publish"]>[0] }
  | { channel: "registration-notice"; payload: Parameters<Channels["registrationNotice"]["post"]>[0] };
export type NewRow = { id: string } & Message;
export type OutboxRow = NewRow & { attempts: number };

export type Result = { row: OutboxRow } & ({ state: "sent" } | { state: "failed"; error: string } | { state: "not tried" });

/** What to store for a row that was not sent. */
export type Retry = { id: string; attempts: number; delaySeconds: number; error: string | null; failed: boolean };

export interface OutboxStore {
  /** Up to `limit` due rows that nobody else gets for `seconds`. */
  claim(limit: number, seconds: number): Promise<OutboxRow[]>;
  remove(ids: string[]): Promise<void>;
  /** Also gives up the claim. */
  planRetries(retries: Retry[]): Promise<void>;
}

export interface OutboxDeps extends Channels {
  /** Milliseconds, only to measure how long a run takes. */
  clock(): number;
  outbox: OutboxStore;
  logError(message: string, error: unknown): void;
}

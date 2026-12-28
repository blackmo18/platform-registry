import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publishOutbox } from "../src/outbox/handler";
import type { NewRow, OutboxDeps, Retry } from "../src/outbox/types";

const EVENT: NewRow = { id: "e", channel: "student-events", payload: { type: "student.registered", studentId: "s-1", schoolId: "sch-1", occurredAt: "2026-06-01T20:00:00.000Z" } };
const CHANGED: NewRow = { id: "c", channel: "student-changed", payload: { studentId: "s-1", schoolId: "sch-1", change: "registered" } };
const NOTICE: NewRow = { id: "n", channel: "registration-notice", payload: { studentId: "s-1", schoolId: "sch-1" } };
type Stored = NewRow & { attempts: number; due: number; claimedUntil: number; failed: boolean; error: string | null };

beforeEach(() => void vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

/** An outbox in memory with the same rules as the table, on the fake clock. */
function setup(rows: NewRow[] = [EVENT, CHANGED, NOTICE], attempts = 0) {
  const table = new Map<string, Stored>(rows.map((r) => [r.id, { ...r, attempts, due: 0, claimedUntil: 0, failed: false, error: null }]));
  const deps = {
    clock: () => Date.now(),
    outbox: {
      claim: vi.fn(async (limit: number, seconds: number) => {
        const due = [...table.values()].filter((r) => !r.failed && r.due <= Date.now() && r.claimedUntil <= Date.now()).slice(0, limit);
        for (const r of due) r.claimedUntil = Date.now() + seconds * 1000;
        return due.map((r) => ({ ...r }));
      }),
      remove: vi.fn(async (ids: string[]) => ids.forEach((id) => table.delete(id))),
      planRetries: vi.fn(async (retries: Retry[]) => {
        for (const r of retries) Object.assign(table.get(r.id)!, { attempts: r.attempts, failed: r.failed, error: r.error, due: Date.now() + r.delaySeconds * 1000, claimedUntil: 0 });
      }),
    },
    studentEvents: { publish: vi.fn(async () => {}) },
    notificationsTopic: { publish: vi.fn(async () => {}) },
    registrationNotice: { post: vi.fn(async () => {}) },
    logError: vi.fn(),
  } satisfies OutboxDeps;
  return { deps, table, run: () => publishOutbox(deps) };
}
const down = async () => Promise.reject(new Error("broker down"));

describe("publish-outbox: happy path", () => {
  it("sends each row on its own channel and removes it", async () => {
    const t = setup();
    await t.run();
    expect(t.deps.studentEvents.publish).toHaveBeenCalledExactlyOnceWith(EVENT.payload);
    expect(t.deps.notificationsTopic.publish).toHaveBeenCalledExactlyOnceWith(CHANGED.payload);
    expect(t.deps.registrationNotice.post).toHaveBeenCalledExactlyOnceWith(NOTICE.payload);
    expect(t.table.size).toBe(0);
  });
});

describe("publish-outbox: claim-rows", () => {
  it("claims up to 100 rows for 60 s", async () => {
    const t = setup();
    await t.run();
    expect(t.deps.outbox.claim).toHaveBeenCalledWith(100, 60);
  });
  it("does nothing when no row is due", async () => {
    const t = setup([]);
    await t.run();
    expect(t.deps.studentEvents.publish).not.toHaveBeenCalled();
    expect(t.deps.outbox.remove).not.toHaveBeenCalled();
    expect(t.deps.outbox.planRetries).not.toHaveBeenCalled();
  });
  it("sends the rows again after a crash before they were recorded, once the claim ends", async () => {
    const t = setup([EVENT]);
    t.deps.outbox.remove.mockRejectedValueOnce(new Error("crash"));
    await expect(t.run()).rejects.toThrow("crash");
    vi.setSystemTime(59_999);
    await t.run();
    expect(t.deps.studentEvents.publish).toHaveBeenCalledTimes(1);
    vi.setSystemTime(60_000);
    await t.run();
    expect(t.deps.studentEvents.publish).toHaveBeenCalledTimes(2);
    expect(t.table.size).toBe(0);
  });
});

describe("publish-outbox: send-rows", () => {
  it("keeps only the row of a channel that is down, and doesn't send the others again", async () => {
    const t = setup();
    t.deps.studentEvents.publish.mockImplementationOnce(down);
    await t.run();
    expect([...t.table.keys()]).toEqual(["e"]);
    vi.setSystemTime(5_000);
    await t.run();
    expect(t.table.size).toBe(0);
    expect(t.deps.notificationsTopic.publish).toHaveBeenCalledTimes(1);
    expect(t.deps.registrationNotice.post).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["student-events", EVENT, (d: OutboxDeps) => vi.mocked(d.studentEvents.publish)],
    ["student-changed", CHANGED, (d: OutboxDeps) => vi.mocked(d.notificationsTopic.publish)],
    ["registration-notice", NOTICE, (d: OutboxDeps) => vi.mocked(d.registrationNotice.post)],
  ])("counts %s as failed after 5 s without an answer, however many rows it has", async (_, row, send) => {
    const t = setup([row, { ...row, id: "second" }]);
    send(t.deps).mockImplementation(() => new Promise(() => {}));
    const run = t.run();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(t.deps.outbox.planRetries).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await run;
    expect([...t.table.values()].map((r) => [r.attempts, r.error])).toEqual([[1, "no answer in 5 s"], [1, "no answer in 5 s"]]);
  });
  it("starts no send after 45 s, and gives the rows back with their attempts", async () => {
    const t = setup([EVENT], 3);
    const claim = t.deps.outbox.claim.getMockImplementation()!;
    t.deps.outbox.claim.mockImplementationOnce(async (limit, seconds) => {
      const rows = await claim(limit, seconds);
      vi.setSystemTime(45_000);
      return rows;
    });
    await t.run();
    expect(t.deps.studentEvents.publish).not.toHaveBeenCalled();
    expect(t.table.get("e")).toMatchObject({ attempts: 3, claimedUntil: 0, due: 45_000, failed: false });
    await t.run();
    expect(t.table.size).toBe(0);
  });
});

describe("publish-outbox: record-results", () => {
  it.each([[0, 5], [1, 10], [7, 640], [8, 900], [18, 900]])("after %i earlier failures, tries again in %i s", async (attempts, seconds) => {
    const t = setup([EVENT], attempts);
    t.deps.studentEvents.publish.mockImplementation(down);
    await t.run();
    expect(t.table.get("e")).toMatchObject({ attempts: attempts + 1, due: seconds * 1000, failed: false, error: "broker down" });
    expect(t.deps.logError).not.toHaveBeenCalled();
  });
  it("keeps a row that failed 20 times, logs it, and doesn't take it again", async () => {
    const t = setup([EVENT], 19);
    t.deps.studentEvents.publish.mockImplementation(down);
    await t.run();
    expect(t.table.get("e")).toMatchObject({ attempts: 20, failed: true });
    expect(t.deps.logError).toHaveBeenCalledExactlyOnceWith("outbox row e for student-events failed 20 times and is not tried again", expect.any(Error));
    vi.setSystemTime(86_400_000);
    await t.run();
    expect(t.deps.studentEvents.publish).toHaveBeenCalledTimes(1);
  });
});

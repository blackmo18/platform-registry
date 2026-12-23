import { afterEach, describe, expect, it, vi } from "vitest";
import { registerStudent } from "../src/register/handler";
import { DuplicateIdNumber, type Deps, type StudentRecord } from "../src/register/types";

const REQUEST = { fullName: "Ana Cruz", idNumber: "S-1", schoolId: "sch-1", dateOfBirth: "2015-06-01" };
const SCHOOL = { id: "sch-1", name: "North High" };

/** Fakes that answer the happy path. `saved` is the database, `held` the locks: key to token. */
function setup(change: (deps: Deps) => void = () => {}) {
  const saved: StudentRecord[] = [];
  const held = new Map<string, string>();
  const deps = {
    now: () => new Date("2026-06-01T20:00:00Z"),
    uuid: () => "id-1",
    schoolDay: vi.fn(() => "2026-06-02"),
    locks: {
      acquire: vi.fn(async (key: string, token: string) => !held.has(key) && !!held.set(key, token)),
      release: vi.fn(async (key: string, token: string) => void (held.get(key) === token && held.delete(key))),
    },
    db: { existsIdNumber: vi.fn(async () => false), insert: vi.fn(async (s: StudentRecord) => void saved.push(s)) },
    schoolCache: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
    schools: { get: vi.fn(async () => ({ ...SCHOOL, address: "1 Main St" })) },
    studentEvents: { publish: vi.fn(async () => {}) },
    notificationsTopic: { publish: vi.fn(async () => {}) },
    registrationNotice: { post: vi.fn(async () => {}) },
    logError: vi.fn(),
  } satisfies Deps;
  change(deps);
  return { deps, saved, held, register: (body: unknown = REQUEST) => registerStudent(body, deps) };
}
/** Nothing saved, nobody told. */
function expectNoEffects({ deps, saved }: ReturnType<typeof setup>) {
  expect(saved).toEqual([]);
  for (const send of [deps.studentEvents.publish, deps.notificationsTopic.publish, deps.registrationNotice.post]) expect(send).not.toHaveBeenCalled();
}
afterEach(() => vi.useRealTimers());

describe("register: happy path", () => {
  it("replies 201 with the student, saves it and tells the three channels", async () => {
    const t = setup();
    expect(await t.register()).toEqual({
      status: 201,
      body: { studentId: "id-1", fullName: "Ana Cruz", idNumber: "S-1", school: SCHOOL, dateOfBirth: "2015-06-01", createdAt: "2026-06-01T20:00:00.000Z" },
    });
    expect(t.saved).toEqual([expect.objectContaining({ studentId: "id-1", registeredDay: "2026-06-02" })]);
    expect(t.deps.locks.acquire).toHaveBeenCalledWith("lock:S-1", "id-1", 30);
    await vi.waitFor(() => expect(t.deps.registrationNotice.post).toHaveBeenCalledWith({ studentId: "id-1", schoolId: "sch-1" }));
    expect(t.deps.studentEvents.publish).toHaveBeenCalledWith({ type: "student.registered", studentId: "id-1", schoolId: "sch-1", occurredAt: "2026-06-01T20:00:00.000Z" });
    expect(t.deps.notificationsTopic.publish).toHaveBeenCalledWith({ studentId: "id-1", schoolId: "sch-1", change: "registered" });
  });
});

describe("register: validate-input", () => {
  it.each([
    ["no body", undefined],
    ["no fullName", { ...REQUEST, fullName: undefined }],
    ["an empty fullName", { ...REQUEST, fullName: "" }],
    ["a fullName of 121 characters", { ...REQUEST, fullName: "a".repeat(121) }],
    ["no idNumber", { ...REQUEST, idNumber: undefined }],
    ["an empty schoolId", { ...REQUEST, schoolId: "" }],
    ["a dateOfBirth that isn't a date", { ...REQUEST, dateOfBirth: "2015-02-30" }],
    ["age 2, one day before turning 3", { ...REQUEST, dateOfBirth: "2023-06-02" }],
    ["age 100", { ...REQUEST, dateOfBirth: "1926-06-01" }],
  ])("replies 400 for %s, before any outside call", async (_, body) => {
    const t = setup();
    expect((await registerStudent(body, t.deps)).status).toBe(400);
    expect(t.deps.locks.acquire).not.toHaveBeenCalled();
    expectNoEffects(t);
  });
  it.each([
    ["1 character", { fullName: "a" }],
    ["120 characters", { fullName: "a".repeat(120) }],
    ["age 3 today", { dateOfBirth: "2023-06-01" }],
    ["age 99, one day before turning 100", { dateOfBirth: "1926-06-02" }],
  ])("accepts %s", async (_, change) => {
    expect((await setup().register({ ...REQUEST, ...change })).status).toBe(201);
  });
});

describe("register: check-duplicate", () => {
  it("replies 409 naming the idNumber when it is registered, without asking for the school", async () => {
    const t = setup((d) => (d.db.existsIdNumber = async () => true));
    expect(await t.register()).toEqual({ status: 409, body: { error: "idNumber S-1 is already registered" } });
    expect(t.deps.schools.get).not.toHaveBeenCalled();
    expectNoEffects(t);
  });
  it("replies 409 while another request holds the lock", async () => {
    const t = setup();
    t.held.set("lock:S-1", "another request");
    expect((await t.register()).status).toBe(409);
    expect(t.held.get("lock:S-1")).toBe("another request");
    expect(t.deps.locks.release).not.toHaveBeenCalled();
    expectNoEffects(t);
  });
  it("replies 409 when the unique index refuses a double submit", async () => {
    const t = setup((d) => (d.db.insert = async () => Promise.reject(new DuplicateIdNumber())));
    expect((await t.register()).status).toBe(409);
    expectNoEffects(t);
  });
});

describe("register: the lock", () => {
  const failures: [string, number, (d: Deps) => void][] = [
    ["the idNumber is registered", 409, (d) => vi.mocked(d.db.existsIdNumber).mockResolvedValueOnce(true)],
    ["the school doesn't exist", 422, (d) => vi.mocked(d.schools.get).mockResolvedValueOnce(null)],
    ["the School Directory is down", 503, (d) => vi.mocked(d.schools.get).mockRejectedValueOnce(new Error("down"))],
    ["the unique index refuses", 409, (d) => vi.mocked(d.db.insert).mockRejectedValueOnce(new DuplicateIdNumber())],
  ];
  it.each(failures)("is released when %s, so an immediate retry can succeed", async (_, status, fail) => {
    const t = setup(fail);
    expect((await t.register()).status).toBe(status);
    expect(t.held.size).toBe(0);
    expect((await t.register()).status).toBe(201);
  });
  it("is released on an unexpected error, which still goes up", async () => {
    const t = setup((d) => vi.mocked(d.db.insert).mockRejectedValueOnce(new Error("db down")));
    await expect(t.register()).rejects.toThrow("db down");
    expect(t.held.size).toBe(0);
  });
  it("is left to expire after a success", async () => {
    const t = setup();
    await t.register();
    expect(t.held.get("lock:S-1")).toBe("id-1");
    expect(t.deps.locks.release).not.toHaveBeenCalled();
  });
  it("isn't taken from a request that got it after ours expired", async () => {
    const t = setup();
    t.deps.schools.get.mockImplementationOnce(async () => {
      t.held.set("lock:S-1", "another request");
      throw new Error("down");
    });
    expect((await t.register()).status).toBe(503);
    expect(t.held.get("lock:S-1")).toBe("another request");
  });
  it("keeps the original reply when releasing fails, and logs it", async () => {
    const t = setup((d) => {
      d.schools.get = async () => null;
      d.locks.release = async () => Promise.reject(new Error("redis down"));
    });
    expect((await t.register()).status).toBe(422);
    expect(t.deps.logError).toHaveBeenCalledWith("could not release lock:S-1", expect.any(Error));
  });
});

describe("register: resolve-school", () => {
  it("uses a cached school", async () => {
    const t = setup((d) => (d.schoolCache.get = async () => SCHOOL));
    expect((await t.register()).status).toBe(201);
    expect(t.deps.schools.get).not.toHaveBeenCalled();
  });
  it("caches a school it had to ask for, for 10 minutes", async () => {
    const t = setup();
    await t.register();
    expect(t.deps.schoolCache.set).toHaveBeenCalledWith("school:sch-1", SCHOOL, 600);
  });
  it("replies 422 for a school that doesn't exist", async () => {
    const t = setup((d) => (d.schools.get = async () => null));
    expect((await t.register()).status).toBe(422);
    expect(t.deps.schoolCache.set).not.toHaveBeenCalled();
    expectNoEffects(t);
  });
  it("replies 503 when the School Directory fails", async () => {
    const t = setup((d) => (d.schools.get = async () => Promise.reject(new Error("down"))));
    expect((await t.register()).status).toBe(503);
    expectNoEffects(t);
  });
  it("replies 503 after 2 seconds without an answer", async () => {
    vi.useFakeTimers();
    const t = setup((d) => (d.schools.get = () => new Promise(() => {})));
    const done = vi.fn();
    const reply = t.register().then((r) => (done(), r));
    await vi.advanceTimersByTimeAsync(1_999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect((await reply).status).toBe(503);
    expectNoEffects(t);
  });
});

describe("register: notify-all", () => {
  it("replies without waiting for the channels", async () => {
    const t = setup((d) => (d.studentEvents.publish = () => new Promise(() => {})));
    expect((await t.register()).status).toBe(201);
  });
  it("logs a channel that fails, and still tells the others", async () => {
    const t = setup((d) => (d.studentEvents.publish = async () => Promise.reject(new Error("broker down"))));
    expect((await t.register()).status).toBe(201);
    await vi.waitFor(() => expect(t.deps.logError).toHaveBeenCalledWith("student-events failed for student id-1", expect.any(Error)));
    expect(t.deps.notificationsTopic.publish).toHaveBeenCalled();
    expect(t.deps.registrationNotice.post).toHaveBeenCalled();
  });
  it("tells nobody when saving fails", async () => {
    const t = setup((d) => (d.db.insert = async () => Promise.reject(new Error("db down"))));
    await expect(t.register()).rejects.toThrow("db down");
    expectNoEffects(t);
  });
});

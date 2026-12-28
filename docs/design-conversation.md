# From design to code: a sample conversation

An architect and a developer design **Register student** with an agent that writes the registry's YAML. The first design is rejected, the second is approved, and building it finds one more mistake. The result is the design in this repo today.

**The conversation is simulated.** The people, and the order of events, are made up. The commands and their output are real: the story was replayed in a copy of this registry without `register`. Some output is shortened, marked `…`, and the stack trace in part 7 is made up. [How it maps to this repo](#how-it-maps-to-this-repo) says where the story and the git history differ.

| Part | What happens | Result |
|---|---|---|
| [1. First design](#1-first-design) | The developer describes it, the agent drafts it | `0.1.0` draft, `check` passes |
| [2. Review: not approved](#2-review-not-approved) | The architect finds six problems | Rejected |
| [3. Redesign](#3-redesign) | Each problem becomes a change in the YAML | `0.2.0` draft |
| [4. Second review: approved](#4-second-review-approved) | Every gap is fixed, accepted or left open | Approved, two items open |
| [5. Plan the code](#5-plan-the-code) | Each step gets a file and a function | 15 planned links |
| [6. Build](#6-build) | A test shows that the design is wrong. Design first, then code | `0.3.0`, 38 tests pass |
| [7. Ship, then debug](#7-ship-then-debug) | The draft goes live. A stack trace leads back to its step | `live` |

The stages are those of [design-first.md](design-first.md), and the review follows its [Review and approve](design-first.md#review-and-approve).

## 1. First design

> **Developer:** We need an endpoint to register a student. Check the input, make sure the ID number isn't taken, check that the school exists, save it, then tell the other systems. Return 201.

The agent reads what exists before it adds anything:

```bash
npm run -s context
```

```bash
npm run -s context -- school/schools
```

> **Agent:** This is what I have.
>
> | Fact | State |
> |---|---|
> | `POST /students`, called by the Registrar web app | said |
> | Student Service, Student DB, topics `student-events` and `student-changed`, webhook `registration-notice` | already in the registry |
> | Schools belong to another platform. Its Schools Service answers `GET /schools/{id}` | already in the registry |
> | Fields of a student | open |
> | How to check the school | open |
> | Does the reply wait until the other systems are told? | open |
>
> Three questions: which fields, how do we check the school, and does the reply wait?

> **Developer:** Full name, ID number, school and age. For the school, just read the `schools` table, it's one query and we skip a network call. And yes, wait, so we know everyone was told.

> **Agent:** I can draft that. One warning first: `school-db` belongs to the School Platform, which offers an endpoint for this. No other platform reads that database today. I'll write it as you said and raise it in the review.

(Today the agent wouldn't write that call: [write-design.md](write-design.md#connect-x-to-y) says to refuse it and offer the endpoint. The story keeps it to show what a review is for.)

```bash
npm run new -- feature student/student/register --entry http:post --path /students --draft
```

The agent fills in the steps. The three that matter later:

```yaml
- id: check-school
  kind: persistence
  label: Check school
  does: Reads the school from the School Platform's database.
  in: [ValidRequest]
  out: [School]
  calls:
    - to: school/res/school-db
      sends: SELECT id, name FROM schools WHERE id = :schoolId
      gets: School | 0 rows → 422
- id: save-student
  kind: persistence
  label: Save student
  does: Inserts the student.
  in: [ValidRequest, School]
  out: [SavedStudent]
  calls:
    - to: student-db
      sends: INSERT Student { studentId, fullName, idNumber, school, age }
      gets: studentId · createdAt
- id: publish-event
  kind: messaging
  label: Publish event
  does: Tells other systems a student was registered, one after the other.
  in: [SavedStudent]
  calls:
    - to: student-events
      sends: student.registered { studentId, schoolId, occurredAt }
      gets: ack { partition, offset }
    - to: notifications-topic
      sends: "student-changed { studentId, schoolId, change: registered }"
      gets: MessageId
    - to: ev/registration-notice
      sends: "POST registration-notice { studentId, schoolId }"
      gets: 2xx from each subscriber
```

```mermaid
flowchart LR
  A[Validate input] --> B[Check duplicate] --> C[Check school] --> D[Save student] --> E[Publish event] --> F[Respond 201]
  B -->|1 row| R[Reject 409]
  B -.-> SDB[(Student DB)]
  C -.->|SELECT| XDB[(School DB<br/>other platform)]
  D -.-> SDB
  E -.->|waits| T1([student-events])
  E -.->|waits| T2([student-changed])
  E -.->|waits| T3([registration-notice])
```

`check` first warns that the service calls `school-db` without listing it. With `school/res/school-db` added under `uses`:

```text
98 files · 5 platforms · 12 services · 27 features · 6 functions · 0 error(s), 0 warning(s)
```

> **Developer:** Zero errors. Can I start coding?

> **Agent:** Not yet. `check` says the files are well formed, not that the design is right. It is still a draft and needs the architect's review.

## 2. Review: not approved

The review uses the diagram and the brief:

```bash
npm run -s context -- student/student/register
```

```text
## Gaps to resolve in review

- [dual-write] It creates in Student DB and publishes student-events, publishes student-changed,
  publishes POST to subscribers in separate steps, and no step mentions an outbox or a shared
  transaction. A crash between them leaves one without the other.
```

> **Agent:** The brief lists one gap. I add one of my own: `check-school` reads another platform's database.

> **Architect:** That one alone stops it. On the platform page there is now a line from Student Service straight into School DB. If the School team renames a column, registration breaks, and they won't know why.

> **Developer:** It's only a read, and it's faster.

> **Architect:** Then cache the answer. The table is theirs, the endpoint is what they promised us. Next: "Publish event" waits for three systems. What does the registrar see if the third one fails?

> **Developer:** An error, I guess. A 500.

> **Architect:** And is the student saved?

> **Developer:** … Yes. So they try again and get a 409, "already registered".

> **Architect:** Right. We'd report a failure for something that worked. Now two clicks on Save, a few milliseconds apart?

> **Developer:** Both run the SELECT, both find nothing, both insert.

> **Architect:** And age: a student registered at 9 is still 9 in our database three years later. **Not approved.** Agent, list the reasons, so the next version can be checked against them.

> **Agent:**
>
> | # | Problem | Where | Found by |
> |---|---|---|---|
> | 1 | Reads another platform's database, so its owner can't change it safely | `check-school` | agent, architect |
> | 2 | The reply waits for three systems. One failing turns a saved student into an error | `publish-event` | architect |
> | 3 | Two requests at once both pass the duplicate check | `check-duplicate` | architect |
> | 4 | Nothing says what happens when the school can't be checked. The contract has no 503 | `check-school` | agent |
> | 5 | `age` goes out of date | contract, `save-student` | architect |
> | 6 | A crash between saving and publishing loses the events | `save-student`, `publish-event` | brief, `dual-write` |
>
> Only number 6 came from the tool. No code was written, so the change costs an edit of the YAML.

## 3. Redesign

> **Architect:** Use the Schools Service for 1, with a cache. For 2, reply once the student is saved and tell the others in the background, side by side.

> **Agent:** What if the Schools Service doesn't answer?

> **Architect:** Two seconds, then stop with 503 and save nothing. An unknown school is a 422.

> **Developer:** For 3, I'd take a short lock on the ID number in Redis, and keep a unique index in the database as the last guard.

> **Architect:** Good. For 5, ask for the date of birth and work out the age when we validate.

> **Agent:** And 6, the crash between saving and publishing? An outbox would close it. That is a new table and something that reads it.

> **Architect:** Not in this version. Keep it open and visible.

The agent changes the draft in place. The lock is new, so it gets its own file:

```bash
npm run new -- resource student/student/res/registration-locks
```

What replaced each problem:

**1 and 4. The school comes from its owner, with a cache and a failure path**

```yaml
- id: resolve-school
  kind: integration
  label: Resolve school
  does: Gets the school from cache, or from the School Directory on a miss.
  in: [ValidRequest]
  out: [School]
  rules:
    - Cache hit → use it
    - Miss → GET /schools/{id}, then cache for 10 min
    - 404 → stop with 422
    - Timeout 2 s → stop with 503
  calls:
    - to: school-cache
      sends: GET school:{schoolId}
      gets: School | miss
    - to: school/schools/by-id
      sends: "GET /schools/{id} · { id: schoolId }"
      gets: School { id, name, address } | 404
      effect: read
```

**2. The reply no longer waits.** The step starts a group with `async: true`, and the group's steps run side by side:

```yaml
- id: publish-event
  # …
  calls:
    - async: true
      to: notify-all
      sends: "[SavedStudent] → student.registered { studentId, schoolId, occurredAt }"
# …
- id: notify-all
  group: Notify all
  parallel: true
  # steps: publish-event-student, publish-event-topic, publish-event-notice
```

**3. A lock comes before the lookup**

```yaml
- id: check-duplicate
  # …
  calls:
    - to: res/registration-locks
      sends: SET NX lock:{idNumber} EX 30
      gets: acquired | held → 409
    - to: student-db
      id: lookup
      sends: SELECT WHERE idNumber = :idNumber
      gets: 0 rows → ok · 1 row → 409
```

**5. The contract** takes `dateOfBirth` instead of `age`, and lists the 503.

```mermaid
flowchart LR
  subgraph V[Input validation]
    A[1 Validate input] --> B[2 Check duplicate]
  end
  B --> C[3 Add school details]
  B -->|1 row| R[Reject 409]
  subgraph G[Get Additional Data]
    G1[3.1 Resolve school] --> G2[3.2 Build record]
  end
  C -->|calls| G
  C --> D
  subgraph P[Persistence and Response]
    D[4 Save student] --> E[5 Publish event] --> F[6 Respond 201]
  end
  subgraph N[Notify all, parallel]
    N1[student-events]
    N2[student-changed]
    N3[registration-notice]
  end
  E -.->|async| N
  B -.-> L[(Registration locks)]
  G1 -.-> SC[(School cache)]
  G1 -.->|GET /schools/id| SS[Schools Service<br/>other platform]
```

```text
99 files · 5 platforms · 12 services · 27 features · 6 functions · 0 error(s), 0 warning(s)
```

## 4. Second review: approved

> **Agent:** The new brief lists more gaps than the first, because the design now says more. Shortened:
>
> ```text
> - [async-no-failure-path] Notify all is started with async: true, and none of its steps says what
>   happens when it fails. …
> - [dual-write] It creates in Student DB and publishes student-events, …
> - [left-behind] 422 from "resolve-school" comes after the feature updates Registration locks.
>   Say whether that is undone, expires, or is meant to stay.
> - [left-behind] 503 from "resolve-school" comes after the feature updates Registration locks. …
> - [no-description] Step "publish-event-student" has no does: line.
> …
> ```
>
> `left-behind` needs an answer: when registering fails, what happens to the lock?

> **Architect:** It expires after 30 seconds. That's fine, write it down.

The agent adds the rule `The lock expires by itself after 30 s` to `check-duplicate`, and the `left-behind` gaps are gone.

> **Developer:** And a failed notification? Nobody waits for it now.

> **Architect:** For now the student counts, not the notice. Log it. We'll decide on retries together with the outbox.

> **Agent:** Then this is the state:
>
> | Item | Decision |
> |---|---|
> | Problems 1 to 5 | fixed in the design |
> | `left-behind` | accepted: the lock expires |
> | `dual-write` (problem 6) | **open**, needs an outbox |
> | `async-no-failure-path` | **open**: the code logs a failure, the design doesn't say who retries |
> | `no-description` on three steps | to be written |

> **Architect:** **Approved.** Five of the six problems are fixed, and I accept the sixth for now. What is open stays in the brief, so nobody forgets it.

## 5. Plan the code

> **Developer:** Now can I start?

> **Agent:** One short step first: where will each step live? I propose one file per part of the diagram.

```bash
npm run -s code -- set student/student/register src/register/handler.ts#registerStudent --planned
```

```bash
npm run -s code -- set student/student/register#resolve-school src/register/additional.ts#resolveSchool --planned
```

… and so on for the others. The plan:

| Step in the diagram | Function |
|---|---|
| the feature itself | `handler.ts#registerStudent` |
| 1 Validate input | `validate.ts#validateInput` |
| 2 Check duplicate | `duplicate.ts#checkDuplicate`, `duplicate.ts#withRegistrationLock` |
| Reject duplicate | `duplicate.ts#rejectDuplicate` |
| 3 Add school details, and its group | `additional.ts#getAdditionalData` |
| 3.1 Resolve school | `additional.ts#resolveSchool` |
| 3.2 Build record | `additional.ts#buildRecord` |
| 4 Save student | `save.ts#saveStudent` |
| 5 Publish event | `notify.ts#publishEvent` |
| 5.1 to 5.3 Notify all | `notify.ts#notifyAll` and one function per channel |
| 6 Respond | `save.ts#respondCreated` |

The links are in `code-map/`. The architecture YAML never names files.

## 6. Build

> **Developer:** `validateInput` is written.

```bash
npm run -s code -- verify student/student --repo .
```

```text
not built yet  student/student/register#resolve-school  src/register/additional.ts#resolveSchool  (no file src/register/additional.ts)
…
student/student: built 6 of 20 linked · …
```

The 20 are all links of the service. Five were built before this feature.

### From step to code

The agent writes `resolveSchool` from the step alone. `in` and `out` give the signature, `calls` what it may touch, and `rules` the conditions:

| In the step | In the code |
|---|---|
| `in: [ValidRequest]`, `out: [School]` | takes the `schoolId` of the request, returns `Promise<School>` |
| `to: school-cache`, `to: school/schools/by-id` | gets only `schoolCache` and `schools` |
| Cache hit → use it | `if (cached) return cached` |
| Timeout 2 s → stop with 503 | `Promise.race` with a timer, `HttpError(503)` |
| 404 → stop with 422 | `if (!found) throw new HttpError(422, …)` |
| then cache for 10 min | `schoolCache.set(key, school, 600)` |

```ts
const TIMEOUT_MS = 2_000;
const CACHE_SECONDS = 600;

export async function resolveSchool(schoolId: string, { schoolCache, schools }: Pick<Deps, "schoolCache" | "schools">): Promise<School> {
  const key = `school:${schoolId}`;
  const cached = await schoolCache.get(key);
  if (cached) return cached;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
  });
  const found = await Promise.race([schools.get(schoolId), timeout])
    .catch(() => {
      throw new HttpError(503, "School Directory is not available");
    })
    .finally(() => clearTimeout(timer));
  if (!found) throw new HttpError(422, `schoolId ${schoolId} not found`);
  const school = { id: found.id, name: found.name };
  await schoolCache.set(key, school, CACHE_SECONDS);
  return school;
}
```

The brief's **What to check** list becomes the tests. `Timeout 2 s → stop with 503` is one of them:

```ts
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
```

### Building shows that the design is wrong

All steps are written, and `verify` says `built 20 of 20 linked`. The developer then tests the lock: a registrar picks a wrong school, corrects it and saves again at once.

> **Developer:** The second try fails with a 409, "is being registered". The lock from the first try is still there.

```text
 × is released when the school doesn't exist, so an immediate retry can succeed
 × is released when the School Directory is down, so an immediate retry can succeed
 …
      Tests  6 failed | 32 passed (38)
```

> **Developer:** I'll just delete the lock when it fails.

> **Agent:** The code does what the approved design says: the lock expires after 30 seconds. So the design is wrong, and it changes first. I stopped building. There is also a trap in "just delete it": if our lock has already expired and another request holds a new one, we would delete theirs. I propose that each lock holds a token of its request.

> **Architect:** I accepted that expiry in the review, and it was the wrong call. Go with the token. After a success, let it expire.

```diff
         rules:
-          - The lock expires by itself after 30 s
+          - If registering fails after this, in any step, the lock is released at once, but only while it still holds this request's token
+          - After a success the lock is left to expire
         calls:
           - to: res/registration-locks
-            sends: SET NX lock:{idNumber} EX 30
+            sends: "SET NX lock:{idNumber} {token} EX 30"
```

Then the code follows:

```ts
export async function withRegistrationLock(idNumber: string, { locks, uuid, logError }: Pick<Deps, "locks" | "uuid" | "logError">, run: () => Promise<Reply>): Promise<Reply> {
  const key = `lock:${idNumber}`;
  const token = uuid();
  if (!(await locks.acquire(key, token, LOCK_SECONDS))) throw new HttpError(409, `idNumber ${idNumber} is being registered`);
  let done = false;
  try {
    const result = await run();
    done = result.status < 400;
    return result;
  } finally {
    // A release that fails must not hide the reply; the lock then expires by itself.
    if (!done) await locks.release(key, token).catch((error: unknown) => logError(`could not release ${key}`, error));
  }
}
```

```text
      Tests  38 passed (38)
```

## 7. Ship, then debug

`--status live` refuses a feature with a planned link that isn't built. Tried right after `validateInput`, it answered `14 of 15 code link(s) of student/student/register@v0 are not built, so it can't go live`. Now it passes:

```bash
npm run versions -- student/student/register@v0 --status live --repo .
```

Later, a log arrives:

> **Developer:** Registrations fail with this. Where do I look?

```text
HttpError: schoolId s-404 not found
    at resolveSchool (src/register/additional.ts:24:21)
    at getAdditionalData (src/register/additional.ts:8:31)
    …
```

```bash
npm run -s code -- find - < trace.txt
```

```text
examples/student-service/src/register/additional.ts  resolveSchool  <- student/student/register#resolve-school  [file and symbol in the text, line 24 in the text]
…
```

> **Agent:** It is step 3.1, Resolve school. Its rule says `404 → stop with 422`, so the code does what was designed: the Schools Service doesn't know `s-404`. Look at who sent that ID, not at this function.

## What this shows

| Lesson | Seen in |
|---|---|
| `check` passing isn't approval. The rejected design had 0 errors and 0 warnings | part 2 |
| The brief asks questions, people answer them. Five of the six problems weren't in it | part 2 |
| Rejecting a draft costs a YAML edit, because no code exists yet | part 3 |
| An accepted gap can still be the wrong decision. Test it | parts 4 and 6 |
| When code and design disagree, the design is settled first, then the code | part 6 |
| One address joins the diagram, the rule, the function, the test and the log | parts 6 and 7 |

## How it maps to this repo

The story ends with the process in [`register/v3/feature.yaml`](../architecture/platforms/student/services/student/features/register/v3/feature.yaml). Leaving comments aside, only the version, and the line naming the contract, differ.

| In the story | In this repo |
|---|---|
| The first design, rejected | never existed here |
| One line, `0.1.0` to `0.3.0`, then live | three lines: `v1` (deprecated, waits for the notices and takes `age`), `v2` (archived), `v3` (live) |
| `dateOfBirth` replaces `age` in the draft contract | a new contract line, `contracts/v2`, so callers of `v1` keep working until its sunset |
| The lock is released on failure | commit `64bfad5` |
| The code and its 38 tests | [`examples/student-service/`](../examples/student-service/README.md), for `register` and `find` |
| Planned links | [`code-map/student/student.yaml`](../code-map/student/student.yaml) |

**Still open today**, as `npm run -s context -- student/student/register` lists: `dual-write`, `async-no-failure-path`, and the missing descriptions of the three publish steps.

A draft, `register@v4` with `publish-outbox`, is meant to close them: [Outbox for Register student](review/2026-12-28-register-outbox-design.md).

Real agents later designed the same feature without knowing this one: [Trial](review/2026-12-28-agent-design-trial.md).

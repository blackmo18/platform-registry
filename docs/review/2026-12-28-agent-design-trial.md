# Trial: can agents design a feature with these skills and docs?

Two teams of real agents designed **Register student** without knowing the design in this repo. One team ran on Opus 5.6, one on Sonnet 5.6.

**Result: yes, with help from the review.** Both teams reached an approved design that solves all six problems of the [sample conversation](../design-conversation.md). But `check` reported 0 errors and 0 warnings for every draft, the rejected ones included. The architect found the mistakes, not the tools.

## How it was done

- Each team had a designer, a developer and an architect, each its own agent. All started from the request in the sample conversation.
- Each designer worked in a copy of the registry without `register`, its code, its tests, and the docs that spell it out. Their logs show no access to the original.
- The developer was told to ask for the shortcuts of the story: read the other platform's table, wait for all channels, avoid an outbox. The architect was told only what it cares about, not what to find.
- **Limits:** one run per model, so this doesn't rank them. Messages were passed on by the main session, some of them shortened. The DSL guide still names a lock on ID numbers, and the docs mention an outbox as a remedy.

## What happened

| | Opus 5.6 | Sonnet 5.6 |
|---|---|---|
| Before drawing | read the registry, one round of questions, no YAML | the same |
| Refused to read the other platform's table | yes | yes |
| First draft | outbox | publish and wait, as the developer asked, with the risk marked "Not decided" |
| First review | rejected: a 503 went on to be saved, no role check, stored age, no retry limits | rejected: a failed age check went on to be saved, lost events, no role check, stored age |
| Approved | second draft | third draft |

## Compared with the design here

| Problem | Here (`v3` live, `v4` draft) | Opus team | Sonnet team |
|---|---|---|---|
| Other platform's data | endpoint and cache | endpoint | endpoint |
| Reply doesn't wait for others | yes | yes | yes |
| Two requests at once | lock in Redis, and a unique index | unique index only | unique index only |
| School Directory down | 503 | 503 | 503 |
| Age goes out of date | birth date | birth date | birth date |
| Lost events | outbox in `v4` | outbox | outbox |
| Checks the caller's role | **no step** | first step: 401, 403, 503 | the same |
| Partner webhook | sent, one row for all partners | left out for now | row saved, sending held |
| A row that keeps failing | stopped after 20 tries, logged | tried for ever, alert on old rows | tried for ever, alert on old rows |

## What it found in our own design

1. **`filter` and birth dates (live).** `register` v3 stores `dateOfBirth`, but `filter` searches by `minAge` and `maxAge`. Nothing says how it gets the age, or what happens to older rows with only an age.
2. **No role check (live).** The contract says "Registrar role", but no step of `register` checks it, and 401 and 403 are not in the contract. `school/admins/add` has a step for the check.
3. **Repeats in `rollup`.** It adds 1 for each event, and no step skips a repeat. Already open in the [outbox design](2026-12-28-register-outbox-design.md).
4. **`notify-inbox`.** It subscribes to `student-changed`, but its contract requires `requestId`, `audience` and `template`, which that event lacks.
5. **Is the lock needed?** Both teams did without it, since the unique index already settles two requests at once. The design doesn't say what happens when Redis is down.
6. **Giving up after 20 tries** in `publish-outbox` can leave an event unsent after an outage of about 3 hours, until someone acts. Both architects preferred to go on trying and alert.

## What it found in the tools

Confirmed by running them or reading the code:

| # | Problem | Where |
|---|---|---|
| 1 | "Gaps: none found" reads like a clean result. The brief misses an answer that means "stop" but goes on to the next step, and `x-auth` with no step that checks it | `src/core/context.ts` |
| 2 | `check` accepts a step that reads another platform's database, against the rule in AGENTS.md | `src/core/model/link.ts` |
| 3 | The guide allows `-> end` in a branch, `check` rejects it | `docs/architecture-dsl.md`, section on branches |
| 4 | Jumping to the first step of the next group is reported as "group is never reached" | `src/core/model/flow.ts` |
| 5 | One wrong value in a feature file also gives "has no folder" errors, with advice to create the file that exists | the loader |
| 6 | The brief of a scheduled feature lists the web app as a caller | `src/core/context.ts`, `callersOf` |
| 7 | The service brief says nobody receives `student-changed`; the queues that subscribe say so only in free text | `npm run context -- student/student` |
| 8 | Mentioning the word "outbox" removes the `dual-write` gap, whatever the design does | `ATOMIC_WORDS` in `src/core/context.ts` |
| 9 | `--entry every:10s` writes a retry after 10 minutes | `npm run new` |
| 10 | The guide says a draft can't be a default line; for a new feature it can. Three file paths in its reference lack the `v<n>` folder | `docs/architecture-dsl.md` |

Suggested by the agents:
- a key for open questions and go-live conditions, shown in the brief. Both teams had to hide them in comments or rules
- in the procedure, questions about who may call an endpoint and about two requests at once

## Next

1. Decide on findings 1 and 2 of our own design: they concern live features.
2. Fix tool problems 1 and 2 first. They are the ones that let a wrong design look finished.

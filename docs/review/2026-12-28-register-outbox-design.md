# Outbox for Register student

**Status: approved and built, not live.** `register` v3 stays live until the questions below are settled and v4 is swapped in.

| Draft | File |
|---|---|
| `student/student/register@v4` | [register/v4/feature.yaml](../../architecture/platforms/student/services/student/features/register/v4/feature.yaml) |
| `student/student/publish-outbox` | [publish-outbox/v0/feature.yaml](../../architecture/platforms/student/services/student/features/publish-outbox/v0/feature.yaml) |

## Problem

In v3, Save student commits, then three messages are sent in the background. A crash in between loses them, and a failed send is only logged by the code. The student exists, but the roster, the reports and partner systems never hear of it.

## Design

```mermaid
flowchart LR
  subgraph R[register v4]
    S[Save student and events] --> A[Respond 201]
  end
  S -->|one transaction| DB[(Student DB<br/>students + outbox)]
  subgraph P[publish-outbox, every 5 s]
    C[Claim rows] --> N[Send rows, 3 channels in parallel] --> U[Record results]
  end
  DB --> C
  U -->|delete sent, plan retries| DB
  N --> K([student-events])
  N --> T([student-changed])
  N --> W([registration-notice])
```

The request, reply, events and webhook keep their contracts. Events now arrive up to about 5 seconds later.

## Decisions, approved 2026-12-28

| Decision | Why | Instead of |
|---|---|---|
| The outbox is a table in Student DB | Only the same database can share the transaction | its own database or a queue, which has the same gap again |
| One row per channel | One channel's retry doesn't repeat the others | one row per student |
| A scheduled feature sends the rows | Nothing new to run; it is visible as a feature | change data capture (Debezium): faster, but one more system to operate |
| The rows of a channel are sent side by side (added while building) | A channel that never answers holds a run up for 5 s, not 5 s per row, which would delay the other channels too | one after the other |
| Every 5 s, 100 rows a run | Nobody waits for these events. Up to 20 rows a second, about 6 registrations | sending right after the save as well: faster, two paths to test |
| Claim 60 s, no new send after 45 s, 5 s per send | A crashed run's rows come back, and a slow run doesn't overlap the next | holding database locks while sending |
| Sent rows are deleted | The table stays small, no cleanup job | keeping them as a history |
| Retry after 5 s, doubling up to 15 min, 20 tries | Covers an outage of about 3 hours | retrying forever, where nobody notices a bad row |

The numbers are proposals, not measurements.

## What it doesn't solve: duplicates

An outbox never loses an event, but it can send one twice: a crash after sending and before Record results repeats it. Receivers must cope:

| Receiver | Duplicate `studentId` today |
|---|---|
| `school/roster/sync-student` | Safe: it upserts by `studentId` |
| `student/reporting/rollup` | **Unclear.** It declares `idempotency: studentId`, but its step adds 1 to a count and none remembers what was counted |
| `notify/dispatcher/route-notice` | **Unclear.** It recognises repeats by `requestId`, which `student-changed` doesn't have |
| Partner systems on `registration-notice` | **Unknown.** The contract doesn't say a notice can repeat. If one partner fails, all get it again |

## Open before it goes live

1. Who is alerted when a row fails 20 times, and who sends it again? It is only logged. The registry has no alert channel for the Student Platform.
2. Does `rollup` really skip a repeated `studentId`? If not, fix that first.
3. Is it acceptable that partners can get a notice twice? If not, the outbox needs one row per partner.

## What is built

| Part | Where, in `examples/student-service/` |
|---|---|
| Table | `sql/outbox.sql` |
| `publish-outbox` | `src/outbox/`, tests in `test/outbox.test.ts` |
| `register@v4` | `src/register/v4/`, next to v3, which is unchanged. Tests in `test/register-v4.test.ts` |

The SQL for claiming, removing and retrying was run once against PostgreSQL 16: four runs at the same time never got the same row. The repeated tests use an outbox in memory.

**Not built**, since the sample has no server or database: saving the student and its outbox rows in one transaction (`insertWithEvents` is passed in, like `insert` in v3), and the 5-second scheduler that skips a run while one is going.

## To go live

1. Settle the three questions, write the two missing parts and create the table. The `detail` of `student-db` should name it.
2. `npm run versions -- student/student/publish-outbox@v0 --status live --repo .` With an empty table it does nothing.
3. `npm run versions -- student/student/register@v4 --replace`. In the other order, events would wait in the table.
4. Move `src/register/v4/` over the v3 files, and correct the links in `code-map/`.

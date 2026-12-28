# Outbox for Register student: design for review

**Status: draft, nothing is built.** `register` v3 stays live until the draft is approved, built and swapped in.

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

## Decisions to approve

| Decision | Why | Instead of |
|---|---|---|
| The outbox is a table in Student DB | Only the same database can share the transaction | its own database or a queue, which has the same gap again |
| One row per channel | One channel's retry doesn't repeat the others | one row per student |
| A scheduled feature sends the rows | Nothing new to run; it is visible as a feature | change data capture (Debezium): faster, but one more system to operate |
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

## Questions for the review

1. Who is alerted when a row fails 20 times, and who sends it again? The design only logs it. The registry has no alert channel for the Student Platform.
2. Does `rollup` really skip a repeated `studentId`? If not, fix that first.
3. Is it acceptable that partners can get a notice twice? If not, the outbox needs one row per partner.

## After approval

1. Settle question 2, then plan and build both features ([design-first.md](../design-first.md), stages 4 and 5). The outbox table needs a migration, and the `detail` of `student-db` should name it.
   `code verify` already counts v4 as built: its links were copied from v3, and `saveStudent` exists but writes no outbox rows. So it can't guard this step; the tests must.
2. Ship `publish-outbox` first. With an empty table it does nothing.
3. Then swap in v4: `npm run versions -- student/student/register@v4 --replace`. In the other order, events would wait in the table.

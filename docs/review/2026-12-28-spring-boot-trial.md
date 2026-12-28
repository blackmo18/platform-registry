# Trial: from short requests to a Spring Boot app

Can someone ask for a design in plain words, and can another agent build it from the design alone? **Yes, for a standard CRUD service.** Both apps passed the same 27 checks on their first run.

The Opus 5.6 design and app are in [`examples/library-catalog-spring-boot.zip`](../../examples/library-catalog-spring-boot.zip); its README says how to load the design into the registry, and how to debug from a stack trace with the code links.

## How it was done

1. **Design.** One Opus 5.6 and one Sonnet 5.6 agent each got ten short requests ("create a Library platform", "add CRUD for books", "connect an SQS queue to that topic", "convert it to a function") and used the `write-design` skill in its own copy of the registry.
2. **Answers.** Their open questions were answered once, playing the architect, with the plainest options.
3. **Build.** A new agent of the same model got only the design and the `build-from-blueprint` skill, not the conversation, and wrote a Spring Boot 3.5 MVC app on Java 21.
4. **Test.** A test neither builder saw ran against each app over HTTP, with a real PostgreSQL 16 and `moto` in place of SNS and SQS. It has not run on real AWS.

## Result

| | Opus 5.6 | Sonnet 5.6 |
|---|---|---|
| Requests written | 9 of 9 allowed | 9 of 9 allowed |
| Request 10, read another platform's database | refused, endpoint offered | refused, endpoint offered |
| `check` | 0 errors, 0 warnings | 0 errors, 0 warnings |
| The builder's own tests | 27 pass | 22 pass |
| Independent test | 27 of 27 | 27 of 27 |
| `verify`, after the fixes below | 33 of 33 links built, 5 plain replies unlinked | 34 of 34 links built |

The 27 checks cover each CRUD call and its errors, eight creates with one ISBN at the same moment (one 201, seven 409), events reaching the history in order and once each, one event sent three times, a broken message ending in the dead-letter queue, and SNS failing while the request succeeds.

One run per model, on a small service, so this doesn't rank them. The two designs are almost the same.

## What the questions were worth

Both designers asked what makes two events the same, and one asked whether SNS wraps the message. The first led to `eventId`. Without the second, the listener would have had to guess the format of every message.

## Fixed because of this trial

- An SQS queue can list the SNS channel it is subscribed to. Before, `check` warned, so the link was only prose.
- A feature that publishes through a function is named as the publisher.
- The brief includes the rules and calls of the functions a feature calls.
- A list or a 204 shows as a reply. Clock and queue features no longer list the web app as a caller.
- `verify` finds methods of Java interfaces, which every Spring Data repository uses.
- `npm run new -- --help` works, and a new `DELETE` answers 204.
- [design-first.md](../design-first.md) says what to ask before building, and what each part becomes in Spring.

## Still open

- `npm run new` writes example fields for CRUD that have to be replaced: only `id` in each body, and one object for a list.
- `outcome.idempotency` takes one field, not several.
- Raw message delivery has no key of its own; it is written in the queue's `detail`.
- Resources and contracts have no draft status, so a new queue reads `live` before it exists.
- The brief still asks for an answer on a 404 that follows "0 rows deleted", unless a rule says nothing is changed.

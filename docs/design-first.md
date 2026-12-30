# Design first: the diagram as blueprint

For a service or feature that doesn't exist yet. The YAML is reviewed before there is code, guides the build, and afterwards is the map of the finished code.

| Stage | Done when | Command |
|---|---|---|
| 1. Landscape: platforms, services, who uses whom | the home and platform pages read right to the architect | `npm run -s context` |
| 2. Contracts: requests, events, errors | `npm run check` says 0 errors, 0 warnings | `npm run new -- feature <p>/<s>/<f> --entry <kind> --draft` |
| 3. Process: steps, calls, failure paths | every gap in the brief is fixed or explained | `npm run -s context -- <p>/<s>/<f>` |
| Review: the architect approves | every problem is fixed, accepted or open, and the architect said yes | see [Review and approve](#review-and-approve) |
| 4. Plan the code: each step names its file and function | every step to be written has a link in `code-map/` | `npm run -s code -- set <f>#<step> <path#symbol> --planned` |
| 5. Build one step at a time | `verify` counts the step as built | `npm run -s code -- verify <p>/<s> --repo <checkout>` |
| 6. Ship | nothing is "not built yet" | `npm run versions -- <p>/<s>/<f>@v<n> --status live --repo <checkout>` |

Stages 1 to 3 follow [from-conversation.md](from-conversation.md). For all six in one example, with a design that is rejected first, read [design-conversation.md](design-conversation.md).

## Review and approve

`check` with 0 errors means the files are well formed, not that the design is right. **No code is planned or written until the architect approves.** If someone asks to start before that, say so.

1. Give the architect the page's link and what is open: the brief's gaps, `TODO`s, values you chose yourself, and anything you noticed. Don't approve it yourself.
2. For each problem found, keep one numbered line: what is wrong, at which step, who found it. If the design is not approved, change the draft in place, then go through the same list again.
3. Each line ends as one of three:

   | Ends as | Write |
   |---|---|
   | fixed | the change in the YAML or the contract |
   | accepted | a rule on the step it is about, in plain words: "A crash here loses the event; accepted for now" |
   | open | a line in your answer, with who decides. Not a YAML comment: neither the page nor the brief shows those |

4. For a design with real alternatives, keep the reasons in `docs/review/<date>-<feature>-design.md`.

**Questions for the architect.** The brief finds few of these. The agent may name one in a line, and writes the answer only once it is given.

- Two of the same request at the same moment: what stops both?
- A step fails after something was saved: what does the caller see, and what does a second try do?
- What does the reply wait for, and what if that part is slow or down? After how long do we stop waiting?
- The same message or request arrives twice: how is it recognised?
- Is a stored value going to be wrong later (an age, a copied name)?
- Who may call it, and which step checks that?
- Which data belongs to someone else, and do we use what they offer for it?
- Does a job or a retry ever stop, and who is told?
- Does each `pattern:` solve a problem that exists today, or is it there just in case? See [When not to use one](patterns.md#when-not-to-use-one).

An accepted risk can still turn out wrong. Test it, and go back to the design if it does.

## While it is a draft

- `status: draft` means designed, not served. The page and card show a dashed **DRAFT** tag, and its details say **Source code (planned)**.
- A draft may be the line its service loads only while the feature has no served line. To redesign a feature that is served, start its next line with `npm run versions -- <feature> --major`.
- `repo:` in service.yaml may name a repo that is still empty.

## Building a step

1. Read the brief. The step's `in` and `out` are the function's parameters and result, its `calls` are what it may touch, its `rules` are its conditions.
2. Write the function at the planned place, and tests from the brief's **What to check** items for that step.
3. Run `verify`. It says `built`, `not built yet` or, for a line that is live, `broken`. `unsure` means the name is there but no declaration was found, so look yourself. Then a count, and the next step to build.

**A step with a pattern** is built from the inside out: the interface, its variants or adapter with their tests, the step that uses it, then the wiring. See [Build it](patterns.md#build-it).

**Ask before building** what the design leaves out and the code needs. Two builders of the same service had to guess all of these:

- the body of an error reply
- maximum lengths, trimming, and whether `"3"` or `1.5` is a number
- how long to wait for another system (an SDK's default can be a minute or more)
- the wait between tries of a queue message (in SQS, the queue's visibility timeout)
- who creates the topics and queues: the app or the infrastructure
- the order of checks when two fail: a 404 or a 409
- package, setting names, region
- which day "today" is: the time zone

If nobody can answer, take the plainest option, leave the design as it is and list the choice in your answer.

**If building shows that the design is wrong, stop.** Propose the YAML change, agree on it, change the YAML, then go on. If only the place differs, correct the link with `code set`. Never let the code differ quietly.

`verify` proves that the planned files and functions exist, not that they do what the step says. The tests do that. Whether the code follows a pattern or style is for the project's review and its own tools.

## Example: Spring Boot MVC with SNS and SQS

What each part of a design became in two apps that were built from the design alone ([trial](review/2026-12-28-spring-boot-trial.md)):

| In the design | In the code |
|---|---|
| `entry: http` | a method of the `@RestController` |
| `entry.fn` | the `@Service` method it calls |
| request and response in the contract | DTO records; `required`, limits and enums as validation annotations with `@Valid` |
| a `validation` step | those annotations. They run in the controller, so other code that calls the service method skips them |
| a `persistence` step | a repository method, or a private method of the service around it |
| `0 rows -> reject-…`, a 404 or 409 | an exception, turned into the status by `@ResponseStatus` or a `@RestControllerAdvice` |
| "the database enforces it too" | a `UNIQUE` constraint, and `DataIntegrityViolationException` → 409 |
| `fn/publish-…` | a `@Component` with `SnsTemplate` |
| `entry: message`, from an SQS queue | a method with `@SqsListener`; it throws to have the message tried again |
| raw message delivery on | the listener takes the event itself, with no SNS envelope to unpack |
| `idempotency: eventId` | a primary key on `event_id` and `ON CONFLICT DO NOTHING` |
| `retry`, `dead-letter` | the queue's redrive policy, not code. 2 tries after the first is `maxReceiveCount` 3 |

A publish must come after the commit: publishing inside a `@Transactional` method can announce a change that is then rolled back.

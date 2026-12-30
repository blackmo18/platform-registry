# Write a design, one request at a time

Recipes for short requests: "add a step", "group these", "create a service", "connect X to Y". Each says what to write, what to ask and what goes wrong. They are for an AI assistant working with an architect or developer, and work the same by hand. For a whole process described at once, start with [from-conversation.md](from-conversation.md). Every key is in [architecture-dsl.md](architecture-dsl.md).

## Rules

1. **Find it first.** `npm run -s context` lists what exists; add an address to see one part. Reuse what is there. If a name fits two things, ask which.
2. **Write only what was asked**, plus what `check` needs for it (a `uses` line, an id, a contract entry). No extra steps, error paths or services.
3. **Ask only when the answer changes the YAML** and you can't find it. Ask everything in one message. Take ids, labels, `kind` and file places from the request and these recipes, and don't ask about them.
4. **Never invent** an owner, a runtime, a field, a failure path or a number. Leave it out, or leave the `TODO` that `npm run new` wrote, and name it in your answer. `check` does not notice a `TODO`: `grep -rn "TODO\|What this" <the files you made>`.
5. **Look at `status` before changing a line.** `draft`: edit it. `live`: say it is live, bump `version`, and edit in place only if callers notice nothing; if they would, ask first (see [Versions](architecture-dsl.md#7-versions-and-explicit-loading)). `archived`: never.
6. **An id is an address.** After changing, moving or removing one, `grep -rn "<old id>" architecture code-map` and correct every branch, call and link.
7. **Finish with `npm run check`**: 0 errors and 0 warnings. Fix the cause; never delete what was asked for to silence it. A platform fails until it has a service, so make both before you check.
8. **Answer in a few lines:** what you wrote, the page's link, what is still open. The architect reviews the design. If you see a problem, say it in one line and still write what was asked, unless a rule of `AGENTS.md` or `check` forbids it.

## Which recipe

| Said | Recipe |
|---|---|
| "create / add a platform, service, feature, function, database, queue, library, app" | [Create](#create) |
| "add a step", "then it …" | [Write a step](#write-a-step) |
| "if … otherwise …", "reject when …" | [Branch](#branch) |
| "group these", "call this phase …", "at the same time" | [Group steps](#group-steps) |
| "add a dependency", "X uses / calls / reads / publishes to Y", "connect X to Y" | [Connect X to Y](#connect-x-to-y) |
| "make this a function", "extract", "reuse this in …" | [Convert to a function](#convert-to-a-function) |
| "use a facade here", "ports and adapters", "MVC" | [Pattern or style](#pattern-or-style) |
| "rename", "move", "remove" | [Rename, move, remove](#rename-move-remove) |

## Create

`npm run new` puts the file in the right folder and lists it in its parent. Then replace the placeholders.

| To create | Command | Ask when not said |
|---|---|---|
| a platform | `npm run new -- platform <p>` | owner. A platform needs a service: ask for the first one |
| a service | `npm run new -- service <p>/<s>` | platform, owner, runtime, who may call it (`facing`) |
| a feature | `npm run new -- feature <p>/<s>/<f> --entry <kind> --draft` | what starts it |
| an event | `npm run new -- asyncapi <p>/<s>` if the service has none, then replace its `todo-happened` channel | the fields, and what makes two of them the same (an `eventId`?) |
| a function of a service | `npm run new -- function <p>/<s>/fn/<id>` | what goes in and out |
| a function several services share | `npm run new -- library <p>/lib/<l>`, then `-- function <p>/lib/<l>/<id>` | |
| a database, cache, queue or topic | `npm run new -- resource <p>/res/<id>`, then set `type` | type, if the name doesn't say |
| an app | `npm run new -- client client/<id>` | which services it uses |

- `--entry` is `http:post --path /loans`, `grpc`, `queue:sqs`, `topic:kafka`, `every:15m`, `cron:"0 3 * * *"`, `webhook --from <sender>`, or `fn` when only code of the same service calls it.
- `facing` is `client` (apps may call it), `platforms` (other platforms may) or `internal` (its own platform only).
- `npm run new` puts example values in some files: the `id` field in a contract, a function's `signature`, a schedule's or queue's `retry` and `idempotency`. `attempts` counts the tries after the first. Replace them with what was said, or list them as open.
- "Microservice", "module" or "API" means a service. "Our system" is usually a platform.

## Write a step

Add it to `processes:` where it happens. Order is top to bottom, so "then" needs no `next:`.

```yaml
- id: save-loan                # the label in kebab-case
  kind: persistence
  label: Save loan             # starts with a verb
  does: Stores the loan.       # one plain sentence
  in: [ValidRequest]           # what it needs: `request`, or an `out` of an earlier step
  out: [Loan]                  # what later steps take in; leave it out when none does
  calls:                       # only if it uses something outside itself
    - to: loans-db
      sends: INSERT loans
      gets: Loan
```

| The step … | `kind` |
|---|---|
| checks the input | `validation` |
| calls another service or outside system | `integration` |
| reads or writes a database or cache | `persistence` |
| publishes or sends a message | `messaging` |
| reshapes data | `transform` |
| works something out, or anything else | `processing` |
| answers the caller | `response`, with `out: 201 with the Loan` |

- One step does one thing. "Validate and save" is two steps.
- A rule that was said ("at most 5 books") goes in `rules:`, in the same words.
- Don't number labels.
- A new field goes in the contract, not in the feature.

## Branch

Put `next:` on the step that decides. The step that replies goes last in `processes:`, and its status in the contract.

```yaml
    calls:
      - to: student/student/find
        id: student-lookup
        sends: "GET /students · { id: studentId }"
        gets: Student | 404
        effect: read
    next:
      on: student-lookup             # whose answer decides; leave out when it isn't a call
      when:
        - 404 -> reject-student
        - else -> save-loan
```

- An arm names a **step**, never a group and never `end`.
- `else` is optional: without it, the flow goes on to the next item in the list. That is the way into a group that comes next, and the only way into one with `parallel: true`. For another group, name its first step.
- To stop without a reply (a job with nothing to do), branch to a last step that has `next: end`.
- If `gets` names an answer nobody described ("what if it's down?"), ask.

## Group steps

Indent the steps under a `group:` in the place of the first one. The steps must follow each other.

```yaml
- group: Save the loan
  id: save-the-loan
  description: Works out the due date and stores the loan.
  steps:
    - id: compute-due-date
      # …
    - id: save-loan
      # …
```

- That is all for steps that simply run in order. Name the group after its phase, without a number.
- **Side by side:** add `parallel: true`. No step may take in what another one of the group makes, and none has a `next:`.
- **Started by a step**, like a function: that step has `calls: - to: <group id>`. Then the group may not contain a `response` step, and no step in it links out.
- **In and out:** add `in: [ValidRequest]` and `out: { Loan: save-loan }` (result: the step that makes it) when the group is called or will become a function.

## Connect X to Y

First find what X and Y are. A line is written on the side that depends on the other: "Loans reads from Student" is written in Loans.

| X → Y | Write | In |
|---|---|---|
| step → next step | nothing if it is the next in the list; else `next: [{ to: <step> }]` | the first step |
| step → another service | `calls: - to: <p>/<s>/<feature>` with `sends`, `gets`, `effect` **and** `uses` | the step; `service.yaml` |
| step → database, cache, queue, topic | `calls: - to: <resource id>` **and** `uses` | the step; `service.yaml` |
| step → an event | `calls: - to: ev/<channel>`, with the channel in `asyncapi.yaml`, **and** the topic under `uses` | the step; `service.yaml` |
| step → function of the same service | `calls: - to: fn/<id>` | the step |
| step → library function | `calls: - to: lib/<l>/<fn>` | the step |
| step → feature of the same service | `calls: - to: <p>/<s>/<feature>`, no `effect` | the step |
| service → service or resource, no step known yet | `uses: - { to: <address>, how: <what for> }` | `service.yaml` |
| SNS topic → SQS queue | the topic's channel in the queue's `events:` too, and `detail` says whether raw message delivery is on (ask) | the queue's `resource.yaml` |
| app → service | `uses: - { to: <p>/<s>, how: HTTPS }` | `client.yaml` |
| feature ← event of another service | `entry: { message: <p>/<s>/ev/<channel> }` | the receiving feature |
| platform → platform | no such line: it is drawn from their services. Ask which service calls which | |

**Ask** when the request doesn't say whether X waits for an answer ("notify", "send"): waiting is the default, `async: true` is not waiting.

**Not allowed.** Say so, and offer the way that is:

| Asked | Instead |
|---|---|
| read or write another platform's database (`check` does not catch this) | call an endpoint of the service that owns it |
| call another service's function | call its endpoint, or move the function to a library |
| call a service of another platform that is `facing: internal` | ask its owner to change `facing`, or use its events |
| an app calls a service that isn't `facing: client` | go through one that is |
| a step back to an earlier one (a loop) | a `rules:` line, "Retry 3 times" |

## Convert to a function

**A group.** The function gets the group's id, steps, `in` and `out`.

1. Give the group an `id`, `in`, `out` and `final: true`. It can't contain a `response` step or a step that links out.
2. `npm run export -- <p>/<s>/<feature> <group id>`
3. Replace the group with one step of the same id, in the same place:

   ```yaml
   - id: save-the-loan
     kind: processing
     label: Save the loan
     does: Works out the due date and stores the loan.
     in: [ValidRequest]
     out: [Loan]
     calls:
       - to: fn/save-the-loan
         sends: ValidRequest
         gets: Loan
   ```

   If a step called the group, change that call to `to: fn/<id>` and remove the group instead.
4. A branch that led to the group's first step now leads to this step.

**A step.** `npm run new -- function <p>/<s>/fn/<id>`. Its `signature` is the step's `in` and `out`. The step stays, keeps its `label`, and gets `calls: - to: fn/<id>`. Move the step's own `calls` and `rules` into the function's `processes:`. If several features have the same step, each keeps its own step and calls the one function; what differs between them is an input (`change`). A function that returns nothing has `output: []`.

**Then:** correct the moved steps' lines in `code-map/`. Who else needs it? Only the same service can call it. For other services, make it a library function.

The export freezes the function (`final:`), so `check` warns when it changes. After a wanted change, bump its `version` and run `npm run freeze -- <p>/<s>/fn/<id>`. While it is still being designed, delete its `final:` block.

## Pattern or style

`pattern:` goes on the step or group whose code uses it, `style:` on `service.yaml`. Both say how code is arranged. If the request changes what happens (a retry, a queue, an order), it isn't a pattern: write it in the flow.

```yml
pattern:
  use: adapter
  why: The bank's format must not spread into our code.   # said by the person, or ask
  roles:
    port: payment-gateway        # a part: a design name, never a class or file
    adapter: bank-client
    wraps: charge                # the id of a call of this step
```

The roles of each pattern are in [Patterns](architecture-dsl.md#patterns). When to use which, and when none: [patterns.md](patterns.md). On a group, variants are steps, and `check` refuses them in a row: use one step with parts, a branch, or `parallel: true`. If nobody asked for a pattern, you may suggest one in a line of your answer; never write it.

## Rename, move, remove

- **Label or name only:** change `label` or `name`. The id stays, so nothing breaks.
- **Id of a step, group or call:** change it, then rule 6.
- **Id of a feature, service, resource or function:** its folder or file, its `id`, the entry in its parent, then rule 6. Ask first if anything outside the service uses it.
- **Move a step:** what it takes `in` must be made before its new place. `check` says when it isn't.
- **Remove:** list what points at it, and ask before removing anything others use. Then remove the file, the entry in its parent and the lines that pointed at it, including a `uses` line no call needs any more.

## Example

A conversation, and what is written for each line. `student/student/find` already exists.

> Create a Library platform with a Loans service. Library team owns it, Node.js, used by our web app. It has its own database.

```bash
npm run new -- platform library
npm run new -- service library/loans
npm run new -- resource library/res/loans-db
```

The owner, runtime and `facing: client` are filled in. The descriptions weren't said, so they are written from the request and mentioned in the answer.

> Add borrowing a book: validate, check the student exists, otherwise reject. Then work out the due date and save the loan.

```bash
npm run new -- feature library/loans/borrow --entry http:post --path /loans --draft
```

The steps are written, and connecting them adds two lines to `service.yaml`:

```yaml
uses:
  - { to: student/student, how: Checks that the student exists }
  - { to: loans-db, how: Stores loans }
```

> Group the due date and saving as "Save the loan".

```yaml
processes:
  - id: validate-input
    kind: validation
    label: Validate input
    does: Checks the request.
    in: [request]
    out: [ValidRequest]
  - id: check-student
    kind: integration
    label: Check student
    does: Asks the Student Service whether the student exists.
    in: [ValidRequest]
    calls:
      - to: student/student/find
        id: student-lookup
        sends: "GET /students · { id: studentId }"
        gets: Student | 404
        effect: read
    next:
      on: student-lookup
      when:
        - 404 -> reject-student
        - else -> compute-due-date
  - group: Save the loan
    id: save-the-loan
    description: Works out the due date and stores the loan.
    final: true
    in: [ValidRequest]
    out: { Loan: save-loan }
    steps:
      - id: compute-due-date
        kind: processing
        label: Compute due date
        does: Works out when the book is due back.
        in: [ValidRequest]
        out: [DueDate]
      - id: save-loan
        kind: persistence
        label: Save loan
        does: Stores the loan.
        in: [ValidRequest, DueDate]
        out: [Loan]
        calls:
          - to: loans-db
            sends: INSERT loans
            gets: Loan
  - id: respond
    kind: response
    label: Respond
    does: Returns the loan.
    in: [Loan]
    out: 201 with the Loan
  - id: reject-student
    kind: response
    label: Reject unknown student
    does: The student is not in the Student Service.
    out: 422 unknown student
```

(`final`, `in` and `out` are for the next request.)

> Convert that group to a function.

```bash
npm run export -- library/loans/borrow save-the-loan
```

The group is replaced by the step shown in [Convert to a function](#convert-to-a-function), and the branch becomes `else -> save-the-loan`.

**Answer:** "Borrowing is at `/platform/library/service/loans/feature/borrow`, as a draft; `check` is clean. Still open: the loan's fields in the contract (it has only an example `id`), the 422 there, how long a loan lasts, and what happens when the Student Service is down."

# Using the registry as context

The registry says what a feature is meant to do: how it starts, its steps, what it calls, what it changes, and how it fails. This guide is about using that before you write code or tests, and while you review a change. It is written for people and for AI assistants alike.

The registry is a **design**, not the code. It can be wrong, out of date, or silent. So use it as context: something to check the code and the tests against, and to ask questions of. Never as proof that the code does what it says.

## The brief

```bash
npm run context -- student/student/register
```

```bash
npm run context -- student/student/register --json
```

It prints one feature as a single document, built from the same model the app draws:

| Section | From | Use it for |
|---|---|---|
| Entry, Input, Output, Errors | the contract the entry names | the shape of the request, reply and failures |
| Outcome | the contract and `outcome:` | acks, retries, dead letter, idempotency |
| Process | the steps, groups, `rules`, `calls`, `next` | the order of work, branches, and what crosses the wire |
| Data flow | worked out from `in` and `out` | which step makes what each step needs: real dependencies, not just order |
| Side effects | worked out from the calls | what must have happened after a successful run |
| Called by | other features' calls and client apps | who is affected when this changes |
| **What to check** | errors, rules, branches, call outcomes, outcome rows | prompts for acceptance criteria and tests |
| **Gaps to resolve in review** | inconsistencies between those | questions for the design review, before code |
| Problems from check | `npm run check` | errors and warnings in this feature's file |

`npm run check` can pass while the brief still lists gaps. Check proves that the files are well formed and connected. The gaps are about whether the design is complete, which only a person can decide.

### Above one feature

```bash
npm run -s context
```

```bash
npm run -s context -- student/student
```

With no address: every platform, service and client, and each dependency from one platform to another. With a platform or service: its features and entries, resources, who calls it (and at which step), and who is on each end of its events. Start here to see how platforms talk to each other without opening a codebase.

### What each gap means

| Gap | Means | Usually fixed by |
|---|---|---|
| `placeholder` | Text written by `npm run new` is still there (summary, a step's `does:`, `TODO` owner). A scaffolded feature passes `check` on purpose, so this is the only place it shows as unfinished. | Writing the real text. |
| `no-errors` | The entry replies, but neither the contract nor any step says how it can fail. | Error responses in the contract, or a rule in the step (a `.proto` cannot declare them). |
| `error-not-produced` | The contract lists an error that no step says it answers. | A rule such as `404 → stop with 422`, or removing the error from the contract. |
| `error-not-in-contract` | A step answers a status the contract does not list, so clients are never told about it. | Adding the response to the contract. A downstream answer such as `School \| 404` is not counted; only what follows the last `→`. |
| `left-behind` | An error is answered after a write on a path that reaches it. The write stays unless something undoes it. | A rule on the step that writes, saying it is released, undone or rolled back, expires, is meant to stay, or that nothing is saved. |
| `dual-write` | A database write and a publish happen in separate steps and nothing names an outbox, CDC or a shared transaction. | Naming the mechanism in the step, or accepting the risk in review. |
| `unhandled-failure` | A call to another service or an outside system says nothing about failure or timeout. | `gets: … \| 503`, or a rule such as `Timeout 2 s → stop with 503`. |
| `no-idempotency` | A message or webhook can be delivered twice and no idempotency key is declared. | `outcome: { idempotency: <field> }`. |
| `unchecked-payload` | Steps or groups write `in`/`out` as free text (other than the last steps' reply), so check cannot follow data through the flow. `check` warns too. | Writing them as lists: `in: [ValidRequest]`. |
| `async-no-failure-path` | A call says `async: true` (to a group, or to a topic, service or anything else), and nothing says what happens when it fails: for a group, none of its steps' rules or `gets`; for any other call, the step's rules and `does` and the call's `gets`. Nobody waits for it, so a failure goes unnoticed unless written. | A rule such as `Timeout 2 s → retry twice, then log and alert`, or `gets: … \| 503`. |
| `unnamed-feature` | A step calls another service by the service's address, and that service answers with several features. **Called by** can then only say "it may not be this one". | Naming the feature: `to: school/schools/by-id` instead of `to: school/schools`. |
| `no-description` | A step has no `does:` line. | One sentence for someone who has never seen the code. |

The gaps come from wording, so they can be wrong both ways. A rule written as "stop with a conflict" instead of "409" is not counted. Treat each one as a question, not as a defect.

## Workflows

### Changing code behind a feature

1. Run the brief for the feature. Read **Called by** first: that is who you can break.
2. Decide whether the change is a design change. If the entry, a step, a call, a rule or a side effect changes, change the YAML or the contract in the same pull request, and bump `version` (see the conventions in [architecture-dsl.md](architecture-dsl.md#conventions-not-checked-but-follow-them)).
3. Run `npm run check`, then the brief again, and compare the two briefs. A new gap is a question for the reviewer.
4. Give an AI assistant the brief with the task. It is shorter and more exact than the YAML, the contract and the code together.

### Creating a feature

From a conversation or a diagram, follow [from-conversation.md](from-conversation.md). Before there is any code, follow [design-first.md](design-first.md).

1. `npm run new -- feature <p>/<s>/<f> --entry <kind>` writes the feature and its contract.
2. Write the contract first: request, reply and errors. Then the steps.
3. Run the brief until **Gaps to resolve in review** is empty, or each remaining gap is a choice you can explain in the pull request.
4. Review the YAML pull request before any code is written. The diagram and the brief are the review material.

### Fixing a bug

1. Find the step and its code: `code where` from a step, `code find -` from a stack trace (see below). Then see where the code and the design disagree. Link to the step: `/platform/<p>/service/<s>/feature/<f>#process:<step-id>`.
2. Decide which one is wrong.
   - If the code is wrong, the brief's **What to check** item for that step is the regression test to write.
   - If the design was wrong or silent, fix the YAML in the same pull request, and say so in its description. A bug in an area the brief listed as a gap is a sign that the gap needed an answer.

### Finding the code of a step

These are plain text matching: no AI is asked, nothing goes over the network, and the same question gives the same answer. They work for any language, because the registry stores a path and a name and never parses code.

```bash
npm run -s code -- where student/student/find#query-students
```

```bash
npm run -s code -- find - < trace.txt
```

| Command | Answers |
|---|---|
| `where <feature>#<step>` | its file and function. With no link of its own: a function it calls, then its group, then the feature, and it says which |
| `find <text>` or `find -` | the steps that match a file, symbol, error code or words, or that a stack trace names |
| `set <feature>#<step> <path#symbol>` | writes the link into `code-map/`; the architecture files stay as they are |
| `set <feature>#tests <path>` | the same for the feature's tests; the details box and the brief show them |
| `verify <service> --repo <checkout>` | whether every file and symbol is still there, and where a moved one went. Exits 1 on a broken link |

`--repo` is the root of a local checkout; with it, answers carry the current line. Universal Ctags makes lines more exact when installed, and is never needed. Exit codes: 0 found, 1 not found, 2 wrong usage. Add `--json` for tools and `--all` for more than the best five.

**The links** are in `code-map/<platform>/<service>.yaml`, one `<address>: path#symbol` line each, so any tool can search them. See [Source code](architecture-dsl.md#source-code-where-a-step-is-written).

**Which search, when.** A step: grep its address in `code-map/`, or `where` for the current line or a step with no link of its own. A stack trace, an error code or words: `find`. A step with no link, or nothing found: search by hand, then save the answer with `set`, so it is searched for once.

**What this is for.** Knowing which step a piece of code belongs to, and the other way round. It isn't a way to go faster: measured, it saved about 3% of an assistant's tokens and no time ([2026-12-22-code-lookup-comparison.md](review/2026-12-22-code-lookup-comparison.md)).

**Limits.** `verify` reads text, not programs. A name that is only mentioned, in a comment say, is `unsure`: listed, not counted as built, and not a failure. A trace from minified or bundled code names no source file, so apply its source map first.

**Setting it up.** [code-mapping.md](code-mapping.md): map a feature step by step, keep links right, and the blocks to copy into a service's own repo and CI.

### Writing tests and acceptance criteria

Turn each **What to check** item into a scenario. They are prompts, not a full list.

| Item | Becomes |
|---|---|
| `happy-path` | One test per Side effects row: after a good request, it happened. |
| `error` | One test per error: the condition, the status, and that the side effects after that step did not happen. |
| `rule` | Boundary tests: just inside, just outside. |
| `branch` | One test per `when`, and one for "none applies". |
| `call-outcome` | One test per answer of a dependency, with that dependency stubbed. |
| `dependency` | One test per dependency: the step that needs the name, when the step that makes it has none (not found, empty, failed). |
| `async` | One test per async call: the group or target fails after the step has gone on. Check what is retried, logged or alerted, and that the caller's result doesn't depend on it. |
| `parallel` | One test per parallel group: one of its steps fails while the others succeed. Check what the group does then (undo, retry the one, fail the whole). |
| `remote-change` | A timeout or retry of the call does not create (update, delete) twice in the other system, and a later failure undoes the change or leaves it on purpose. |
| `delivery` | Redelivery with the same idempotency key changes nothing; after the last retry the message reaches the dead-letter queue. |

Then look at what the brief does **not** list. It cannot know about authorization beyond the contract's `x-auth`, concurrency, data limits, performance, or anything nobody wrote down. Those are on the reviewer.

Example, from `student/student/register`:

```gherkin
Scenario: a school the School Directory does not know
  Given the School Directory answers 404 for schoolId "s-404"
  When a registrar posts a valid student with schoolId "s-404"
  Then the reply is 422
  And no row is written to Student DB
  And nothing is published to student-events, student-changed or registration-notice
  # Gap from the brief: the registration lock for the idNumber is still held (expires after 30 s)
```

## Reviewing a pull request that changes `architecture/`

- Run the diff first. It compares the files on disk with the commit where the branch left its base, and prints Markdown for a comment:

  ```bash
  npm run -s diff -- origin/main
  ```

  It lists new and removed **side effects**, new problems from `check`, files **changed without a version bump**, features added or removed, and for each changed feature its steps, calls, new and resolved gaps, and who it affects. `--strict` exits 1 when a version was not bumped; `--json` gives the same as data. In this repo, CI writes it to the job summary of every pull request.
- For a feature the diff marks as changed, read its whole brief. Every new gap, removed scenario or new caller is worth a comment.
- Check that **Called by** is complete. A caller that calls the service without naming the feature is shown with a warning: it may or may not be affected.
- Read **Side effects** together with the `effect:` lines in the diff. A call to another service or an outside system is listed only by what its `effect:` says, so an `effect: read` on a call that changes something hides it. `check` warns only when `effect:` is missing, not when it is wrong.
- Read **Data flow** for each changed step: a new name, or a name now made by a different step, changes what depends on what.
- `check` passing says the files are well formed. It does not say the design is right.

# Registry review, 2026-12-18

A review of the registry as the people who will use it: an architect writing features, a developer changing code behind them, a tester writing acceptance criteria, and a peer reviewing pull requests. Each finding has the evidence for it, so it can be checked. The last part lists what this branch changed and why, and what to do next.

State reviewed: `main` at `0285e52`. 97 files, 5 platforms, 12 services, 27 features. `npm run check` reported 0 errors and 0 warnings; `npm test` had **2 failing tests** (see 4.1).

## 1. The most important functionality that is missing

### 1.1 No way to see what a change does to the design (highest priority)

The registry is shared through git and changed by pull requests, but it only shows one state: the files on the current branch. A reviewer of a YAML pull request sees a text diff and must imagine the diagram. Nothing answers "what does this change break or add?":

- no diff of the model between two git refs (steps added or removed, calls that change target, side effects that appear, callers affected);
- no list of who depends on a changed feature, contract operation or event;
- `version` must be bumped by hand (convention 8), and nothing checks that it was.

**Proposal.** `npm run diff -- <base-ref>`: load the model at both refs (git worktree or `git show` into a temp folder), compare entity by entity, and print a Markdown summary ready for a pull request comment: changed features with their brief's new gaps, new or removed side effects, affected callers, and files changed without a version bump. Later, the same diff as a page in the app, with added and removed boxes coloured.

### 1.2 No link from the design to the code and the tests

A feature knows its contract, but not where it is implemented or tested. `repo` exists only on platforms and services, as free text (`repo: Owned elsewhere · roster.svc`). So the registry cannot say "this step is `RegisterHandler.checkDuplicate`", and nothing can tell whether the code still matches.

**Proposal.** Optional `code:` on features and steps (`path#symbol`, relative to the service's `repo`) and `tests:` on features. Show them in the details box and the brief. That makes the brief usable as context for an assistant without a search through the codebase, and lets a later check find code that no longer exists.

### 1.3 No status or lifecycle

Everything drawn looks equally real. There is no way to say a feature is proposed, being built, live, deprecated or removed, so a design for next quarter and production today look the same. **Proposal:** `status: proposed | building | live | deprecated` on features, operations and services, drawn as a tag, with a filter.

### 1.4 What the design cannot express

These questions come up in every design review and have no key to answer them, so they end up in free text or nowhere: who may call it beyond the contract's `x-auth`; latency and availability targets; which data is personal; rate limits; ownership on call. Add them only when a team asks, one key at a time; this list is a reminder of where the gaps are, not a backlog.

## 2. Conventions that are confusing, not streamlined or not intuitive

| # | Convention | Why it confuses | Suggestion |
|---|---|---|---|
| 2.1 | `in` / `out` are checked when written as a list and ignored when written as a string. | The same key has two meanings, chosen by punctuation. **26 of the 27 sample features** use only strings, so the flow checker in effect checks one feature (`register`). | Make lists the default in `npm run new` templates and in the docs; warn on strings in new files; keep strings only for a reply step's `out`. |
| 2.2 | A group is either "steps run in order" or "a function a step calls", depending on whether any step calls it. | The same YAML means different things depending on a line elsewhere in the file, and rules differ (a called group may not link out). | Make it explicit: `group:` for inline, `function:` (or `callable: true`) for a called block. |
| 2.3 | A bare id is looked up as a resource, then a function or event, then a service, then a platform. | Adding a file can change what an existing reference means (see 3.1). | Warn when a bare id matches more than one kind; prefer prefixed refs (`res/`, `svc/`) in new files. |
| 2.4 | `next:` with every link conditional falls through to the item below when no condition holds. | The default path is invisible in the YAML and the diagram does not draw it. | Allow `- to: <id>, otherwise: true`, and draw the implicit default when a step has conditional links. |
| 2.5 | Side effects are inferred from the first word of `sends:` (`INSERT`, `SET`…) and the step `kind`. | Wording decides behaviour. `sends: save student` on a database counts as a read. | Ask for `effect:` on database calls whose `sends` starts with no known verb (a hint, not an error). |
| 2.6 | Calls to a service (`to: student/student`) and to a feature (`to: student/student/find`) are both allowed. | Impact analysis cannot tell which feature a service-level call reaches. | Warn when the target service has more than one feature and the call does not name one. |
| 2.7 | Names: `school/roster` is called "Students Service" (code `SVC-SCH-STU`); `student/student` is "Student Service". | Two services with almost the same name in two platforms, and the address does not match the name. | Rename the sample, and say in the conventions that `name` should read like the id. |
| 2.8 | AGENTS.md listed four entry kinds; the code and README have five (`webhook`). | The instructions given to assistants contradicted the code. | Fixed on this branch. |

## 3. What can mislead a human reviewer into a wrong decision

### 3.1 Adding a file silently changes what existing references point at (severity: high)

`platforms/school/services/roster/service.yaml` has `uses: - to: schools`, which today means the Schools Service. Adding an unrelated file `platforms/school/resources/schools.yaml` (a database) re-binds it: `schools -> school/res/schools`. `npm run check` still says 0 errors, 0 warnings. The pull request shows one new file; the reviewer has no reason to look at `roster`, whose diagram now shows a database where a service was. Reproduced on this branch with a throw-away copy.

Fix: warn when a bare id resolves to one kind while another kind with the same id exists (2.3).

### 3.2 "Side effects" looks complete and is not

It lists database and cache writes and publishes. A POST to another service or an outside system is left out by design. `fees/payments/create-payment` shows one side effect, "writes Payments DB", and not the payment intent it creates at the provider, the one effect that involves money. A reviewer asking "what does this change?" gets a confident, short and wrong answer.

Fix: list calls to external resources and non-read calls to other services as a third kind, "calls", in the box, or title the box "Writes and publishes".

### 3.3 `check` passing is read as "the design is right"

It means the files parse and connect. The brief added on this branch finds, in the samples, among others:

- contract errors no step produces: `create-payment` (404, 502), `enroll` (404, 409), `find` (400, 404), `filter` (400, 503), `admins/add` (404, 409), `auth/verify` (401), `schools/by-id` (404);
- a database write and a publish with no outbox: `register`, `payment-confirmed`;
- outside calls with no failure handling: `create-payment` → provider, `send-email`, `send-sms`, `nightly-reconcile`, `payment-confirmed` → ledger;
- `register`: the registration lock taken in `check-duplicate` stays held when the request then fails with 409, 422 or 503 (it expires after 30 s, but that is not said). It is also never released on success.

### 3.4 `uses` and calls could drift apart silently

Convention 5 said keep them in step, nothing checked it, and the app merged call-derived dependencies into `uses` without marking them, so the service page looked right either way. Three samples had drifted (`roster` → `roster-inbox`; `student` → `registration-locks`, `notifications-topic`). Fixed on this branch: `check` now warns.

### 3.5 Version numbers say nothing reliable

Convention 8 asks for a bump on every change, unchecked. A reviewer cannot use `version` to tell whether a feature changed. See 1.1.

## 4. Other things to note

1. **The test suite was red on `main`.** Two tests in `tests/unit/views.test.ts` still asserted the old home layout (lanes, bezier curves) that AGENTS.md says the owner replaced with rows and routed right-angle lines. Other tests in the same file guard the new layout, so the file contradicted itself. Fixed on this branch.
2. **The e2e suite was not run** in this review (it needs a production build and a browser). Run `npm run e2e` before merging.
3. **`npm run typecheck` is required for types**: plain `tsc --noEmit` fails until `next typegen` has run. Worth a line in the README.
4. **There is no CI config** in the repository, so `check`, tests and lint only run if someone remembers. A minimal workflow (`npm ci`, `npm run check`, `npm test`, `npm run lint`, `npm run typecheck`) would make the guarantees in the README true for every pull request.
5. **The app can only be read.** Changes always go through YAML, which suits a git-shared repository, but the app has no "edit this file" link from a box to its file and line, which would cost little (`source.file` and `line` are already in the model).

## 5. What this branch changes, and why

| Change | Why | Files |
|---|---|---|
| `check` warns when a feature calls a resource, or another service, its feature or its event, that its service does not list under `uses`, once per target, at the call. | 3.4. Convention 5 was documented and not enforced, and the samples had drifted. Functions and libraries are left out: they are code, not runtime dependencies. A `uses` entry nothing calls is **not** warned about, because a service can depend on something outside any feature (auth middleware). | `src/core/model/link.ts`, `tests/unit/validation.test.ts`, `docs/architecture-dsl.md`, `README.md` |
| Added the three missing `uses` to the samples, with a minor version bump. | They were real drift found by the new warning. | `architecture/platforms/school/services/roster/service.yaml`, `architecture/platforms/student/services/student/service.yaml` |
| `npm run context -- <feature> [--json]`: one brief per feature with **What to check** and **Gaps to resolve in review**. | The second half of the request: use the registry as context for code, tests and review. It lives in `src/core` with no UI dependency, so the app can show the same brief in a tab later, and tests cover it. Gaps are heuristics over wording, so they are shown as questions and never fail `check`. | `src/core/context.ts`, `scripts/context.ts`, `tests/unit/context.test.ts`, `package.json` |
| Two stale home-page tests rewritten to assert the layout AGENTS.md describes. | 4.1. Rewritten, not deleted: they now check that clients sit above platforms, platforms above libraries, every line goes downward, and every line is routed rather than curved. | `tests/unit/views.test.ts` |
| AGENTS.md: `webhook` added to the entry kinds; a section on running the brief before changing code, tests or reviewing. | 2.8, and so assistants use the brief by default. | `AGENTS.md` |
| Guide for people and assistants on using the brief for changes, new features, bug fixes, tests and review. | The request's second half, written down where the team will find it. | `docs/using-as-context.md` |

Design choices worth a second opinion:

- **Path-aware "left behind".** A write counts as left behind by an error only when the write's step can run before the error's step on some path (order, link or group call), not merely when it has a lower number. Without that, `reject-duplicate` (step 9) wrongly blamed `save-student` (step 6).
- **Only what follows `→` counts as our answer** in a rule or a call's `gets`. Otherwise `School | 404` from the School Directory was reported as an error `register` returns.
- **Dual write only for databases.** A lost cache write is refilled; a database row without its event is not.

## 6. Next steps, in order

1. Warn on ambiguous bare references (3.1, 2.3). Small change in `resolve`, prevents the worst silent error found.
2. Model diff between git refs for pull requests (1.1).
3. Rename or retitle Side effects, or count outside calls (3.2).
4. Lists as the default for `in`/`out` in templates and docs (2.1), then convert the samples so the flow checker covers them.
5. CI workflow (4.4).
6. `code:` and `tests:` pointers on features (1.2), shown in the brief.
7. A Review tab on the feature page that shows the brief's checklist and gaps.

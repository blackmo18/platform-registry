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
| 2.2 | A group is a phase of the feature until it is exported to a service function (the intended design, confirmed by the owner). The group is clear; the path from phase to function was not. | (a) After export the group and the function both exist until the swap, and only the function was protected: editing the frozen function warned, editing the group (the copy that runs) said nothing and only the ⇄ fn tag disappeared. (b) Export accepted a group with a `response` step, e.g. `register/persistence-and-response` holds `respond` (201 to the caller), which a function cannot do. (c) `to: get-additional-data` runs the group and `to: fn/get-additional-data` runs the function: the swap is a one-prefix change a reviewer must know to read. (d) The DSL guide calls a group "a function block" before it is exported, and a step may call a group, so a phase can behave like a function before it is one. `in`/`out` being optional is not a problem: a function may stand alone. | (a) and (b) fixed on this branch: `check` warns at a final group that no longer matches its frozen function; `export` refuses a group with a response step. (c) and (d) left as they are; worth a sentence in the guide if reviewers trip on them. (e) It was also unclear which step's result a group returns, and `check` accepted a group out that a branch inside the group could skip. Fixed: a group's `out` is now a map naming the step each result comes from (`{ StudentRecord: build-record }`, or `{ Name: in }`), and that step must run on every path through the group. |
| 2.3 | A bare id is looked up as a resource, then a function or event, then a service, then a platform. | Adding a file can change what an existing reference means (see 3.1). | Warn when a bare id matches more than one kind; prefer prefixed refs (`res/`, `svc/`) in new files. |
| 2.4 | `next:` with every link conditional falls through to the item below when no condition holds. | The default path is invisible in the YAML and the diagram does not draw it. | Allow `- to: <id>, otherwise: true`, and draw the implicit default when a step has conditional links. **Fixed (2026-12-21)**, see below. |
| 2.5 | Side effects are inferred from the first word of `sends:` (`INSERT`, `SET`…) and the step `kind`. | Wording decides behaviour. `sends: save student` on a database counts as a read. | Ask for `effect:` on database calls whose `sends` starts with no known verb (a hint, not an error). |
| 2.6 | Calls to a service (`to: student/student`) and to a feature (`to: student/student/find`) are both allowed. | Impact analysis cannot tell which feature a service-level call reaches. | Warn when the target service has more than one feature and the call does not name one. |
| 2.7 | Names: `school/roster` is called "Students Service" (code `SVC-SCH-STU`); `student/student` is "Student Service". | Two services with almost the same name in two platforms, and the address does not match the name. | Rename the sample, and say in the conventions that `name` should read like the id. |
| 2.8 | AGENTS.md listed four entry kinds; the code and README have five (`webhook`). | The instructions given to assistants contradicted the code. | Fixed on this branch. |

## 3. What can mislead a human reviewer into a wrong decision

### 3.1 Adding a file silently changes what existing references point at (severity: high)

`platforms/school/services/roster/service.yaml` has `uses: - to: schools`, which today means the Schools Service. Adding an unrelated file `platforms/school/resources/schools.yaml` (a database) re-binds it: `schools -> school/res/schools`. `npm run check` still says 0 errors, 0 warnings. The pull request shows one new file; the reviewer has no reason to look at `roster`, whose diagram now shows a database where a service was. Reproduced on this branch with a throw-away copy.

Fix: warn when a bare id resolves to one kind while another kind with the same id exists (2.3).

**Fixed (2026-12-19).** `check` now warns at every bare reference that fits more than one thing, names each match and how to write it (`res/schools` or `school/schools`), and keeps reading it as the first. With the database above added, it warns at all four places that say `schools`: the Roster and Admins services and two of their features, not only the one first found. The sample had seven such references already, every one a queue named after its channel (`roster-inbox`, `notify-inbox`, `email-jobs`, `sms-jobs`); they now say `res/…`, and the scaffolder writes `res/…` too.

### 3.2 "Side effects" looks complete and is not

It lists database and cache writes and publishes. A POST to another service or an outside system is left out by design. `fees/payments/create-payment` shows one side effect, "writes Payments DB", and not the payment intent it creates at the provider, the one effect that involves money. A reviewer asking "what does this change?" gets a confident, short and wrong answer.

Fix: list calls to external resources and non-read calls to other services as a third kind, "calls", in the box, or title the box "Writes and publishes".

**Fixed (2026-12-19).** A call to another service, a feature or an `external` resource now says what it does there with `effect:` (`create`, `update`, `delete`, `publish` or `read`), and `check` warns when it is missing, with a guess from `sends` in the hint. Every value but `read` is listed in Side effects, so create-payment now lists "creates in Payment provider". Database and cache calls are still guessed, and now say `create`, `update` or `delete` from the statement verb instead of "writes". The old `write` and `call` values are refused with a hint. The brief adds a prompt for each such remote change: what a timeout or retry does there, and whether it is undone when a later step fails. This also settles 2.5 for calls to services and outside systems; database calls are still guessed.

### 2.1 follow-up: checked in/out everywhere, and the data flow shown (2026-12-19)

**Fixed.** `in`/`out` written as text is now a warning (the last steps' reply may stay text), and every sample feature was moved to lists of whole payload names. A step that needs one field takes the whole payload. Moving them showed one real gap, in create-payment: `check-student` took `studentId`, which no step handed on as its own payload; it now takes `ValidRequest`. Outputs that nothing used were dropped (`check-student`, `post-ledger`, `put-event`, `record`, `apply-change`, `upsert-count`, `verify-caller`); each call's `gets:` still says what comes back. From the lists the model works out who makes each name a step takes in. Group and step cards show it as **How it works**, with `Takes in … → used by` and `Hands on … ← step` rows, and say when a step only runs after another without using what it makes. The brief has a **Data flow** section and one `dependency` question per name a step gets from an earlier step.

**2.4 fixed (2026-12-21), with three traps around it.** A branch is now `next: { on?: <call id>, when: [<condition> -> <step>, …, else -> <step>] }`, tried top to bottom like Kotlin's `when`. `else` is optional (owner's call, 2026-12-21): without it the flow goes on to the next item, with no warning. The details box and the brief name that path, and the brief lists a scenario per arm; the diagram draws it only when it leads to another column. Arms may be typed with `then`; `check` warns and `npm run tidy` rewrites them to `->`. Three traps that `check` let through before, each tried on a copy of register:
- *A list read as if/else runs every entry.* A `when:` on a list link is now an error with the arm to write, and a list that jumps to two steps at once is a warning.
- *A missing `next: end` let Respond 201 run on into Reject 409.* A reply ends the request: a `response` step with no `next:` stops the process, so register drops both `next: end` lines and nothing runs on into Reject.
- *A branch written as a call to a group returned from the 409 and saved the student anyway.* A call comes back, so calling a group that contains a `response` step is now an error that says to branch to the reply instead.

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

## 7. Recheck on `claude/platform-registry-app` at `e106d0d`

The base branch gained **saved layouts** (`e106d0d`: drag boxes, keep a draft in the browser, save `layouts/<page>.json` under `npm run dev`). This branch now merges it. With it merged: `npm run check` reports 0 errors and 0 warnings, 247 tests pass, and lint and typecheck are clean. `src/core/model`, `src/core/address.ts` and `src/core/entry` did not change in `e106d0d`, so findings 1 to 4 still hold as written. Below is what is new.

### 7.1 Saved layouts, reviewed

What works well:
- The page says which layer it shows ("Draft · saved in this browser", saved, or automatic), and warns when the saved file changed under a draft. Two reviewers looking at the same commit can still see different diagrams, but each can tell that they do.
- Pins are keyed by node id and validated with a strict schema. A bad page key cannot leave the `layouts/` folder, and a stale file is ignored rather than breaking the page.
- Saving is refused outside `npm run dev`, and the file is written with sorted keys, so a re-save gives a clean diff.

Problems:

| # | Problem | Evidence | Severity |
|---|---|---|---|
| 7.1.1 | **A new box inside a pinned lane can land on an existing box, or outside its lane.** `applyPins` only nudges top-level boxes ("never moves children") and keeps the saved lane size. | Save the School platform page as laid out today, then add two client-facing services. `service:school/timetable` overlaps `service:school/admins`, and `service:school/grades` sits at y 282 to 370 in a lane saved as 339.6 high (the automatic layout would now make it 555.6). Reproduced with the real layout code and a throw-away copy. The overlap test in `views.test.ts` covers only automatic layouts. | High: a box hidden under another one is a wrong diagram, and the page gives no sign of it beyond "added". **Fixed:** an unpinned box now moves clear of its siblings in a lane as at the top level, a lane grows to hold its boxes (an inner lane first), and siblings below or to the right of a grown lane move by as much. `tests/unit/pins.test.ts` replays this School page case. |
| 7.1.2 | **A saved layout of `/` can undo the owner's chosen arrangement for everyone.** AGENTS.md fixes the home page in rows (clients, platforms, libraries). Anyone can drag a library above a platform under `npm run dev`, save, and commit. | Lines still route cleanly (the `routeLines` test moves boxes upward), but nothing keeps the rows. | Medium: needs a decision, not necessarily code. |
| 7.1.3 | **`npm run check` does not look at `layouts/`.** An invalid file is skipped with a server log line only. A file for a page that no longer exists, after a rename, stays forever. | `scripts/check.ts` loads `architecture/` only; `readLayoutFile` returns null and logs a warning. | Low: harmless at runtime, but it builds up and hides mistakes in review. |

Proposed fixes:
- 7.1.1 (done): grow a pinned lane to fit its unpinned children, and move an unpinned child below its pinned siblings, as top-level boxes already are. Then extend the overlap test to a saved layout plus a new service.
- 7.1.2: either refuse to save the home page, or keep row order when pins are applied there. The owner decides.
- 7.1.3: have `check` validate `layouts/*.json` and warn on a file whose page does not exist.

### 7.2 Use case: an architect adds a feature

`npm run new -- feature school/roster/withdraw --entry http:delete --path "/roster/{studentId}"`, then `npm run check`:

- **The unfinished feature passes the gate.** `check` reports 0 errors and 0 warnings for a feature whose summary is "What this feature does." and whose steps say "Checks the request." and "Returns the result.". The contract also gets a placeholder `id` query parameter. The same goes for `owner: TODO team` in a scaffolded service. This is deliberate: the scaffold tests require it, and the docs promise "passes check straight away". But AGENTS.md uses "check reports 0/0" as the definition of done, so a placeholder counts as done. **Decision needed:** warn on template text in `check` (and change the scaffold tests), or keep the gate as it is and rely on the brief.
- **The brief called it "none found".** Fixed on this branch: the brief now reports `placeholder` and `no-errors`. A test scaffolds a feature, so the brief and the templates stay in step.
- **"Called by" lists every client app of the service for every feature.** `client/school-portal` showed as a caller of a feature created a second earlier. Clients declare services, not operations, so the brief cannot know which feature a client calls. Now worded as "client app" but still listed; a client `uses` entry that names operations would fix it at the source.

### 7.3 Use case: a quality engineer runs the brief over every feature

With the new gaps, six features reply without saying how they can fail: `fees/ledger/post-entry`, `school/admins/list`, `school/roster/list`, `school/schools/get-school-grpc`, `school/schools/by-address` and `school/schools/by-name`. Three are gRPC. A `.proto` cannot declare errors, so for those the steps must say how they fail, and today they don't.

### 7.4 Next steps, updated

1. ~~Fix 7.1.1 (box overlap in a pinned lane).~~ Done. It is a wrong diagram, and the fix is contained in `applyPins`.
2. ~~Warn on ambiguous bare references (3.1), and on bare references that move when a version is promoted (8.3).~~ Done.
3. Decide 7.2: template text in `check`, or brief only.
4. Decide 7.1.2: home-page saving.
5. Then the earlier list: model diff for pull requests, Side effects wording, lists for `in`/`out`, CI, `code:` pointers.

## 8. Versions and explicit loading

The owner asked for YAML versioning that is easy to manage, version, archive and update, with old versions **served side by side**, for what changes most: features, contracts, resources, libraries and clients.

### 8.1 Review of the first proposal, and what was built instead

| Proposal | Problem | Built |
|---|---|---|
| A file per full version, `features/register/version-1.1.0.yml` | A typo fix makes a new file. Patch and minor versions are never served side by side, so folders fill with files nobody serves, and pull requests show whole new files instead of diffs. | One folder per **major line**, `features/register/v1/feature.yaml`. Minor and patch changes edit it in place. |
| `service.yml` names the current version of each feature | With a file per full version, the current version is stated in three places (the map, the file name, `version:`), and every patch touches the service file. | First built as `status: current` in the line itself. **Revised (2026-12-19) at the owner's request**: with one folder per major line the map names only the major (`register: v2`), so it changes only on promotion, and it stops the service page listing every line. See 8.4. |
| Contracts unchanged | v1 and v2 of a feature would read the same contract, so a breaking contract change overwrites the old one. | `contracts/v<n>/` per line; each feature names its line with `contract: v<n>`. |
| No way to call an old version | — | `@v<n>` pins a line: `student/student/register@v1`. |

The rules `check` enforces are listed in the DSL guide under "Versions and explicit loading". The sample now has `register` v1 (deprecated, sunset 2027-06-30, on contract v1 with `deprecated: true`) and v2 (the default, on contract v2, `dateOfBirth` instead of `age`).

This also answers **1.3** (no status per feature), for features. **3.5** stays open: nothing checks that `version` was bumped.

### 8.2 Bugs found while building it

- **A call to a feature that sorts later was "not found".** Features joined the model one by one, in alphabetical order, while their calls were resolved. `fees/payments/…` calling `student/student/register` failed; calls to features that sort earlier worked. The sample only had the second kind, so nobody saw it. Fixed: every feature is known before any call is resolved. Test: `validation.test.ts`.
- **The scaffolder wrote a contract's version without looking at its folder.** A new `.proto` in `contracts/v0/` got `package ….v1`, and a new `asyncapi.yaml` added to an existing `v2/` got `info.version: 0.1.0`. Fixed, and `check` now warns when a contract's `info.version` or proto package suffix disagrees with its folder.
- **The walkthrough would have failed.** `npm run new` now writes a feature at `v0/` with `0.1.0`, but `docs/create-a-platform.md` told the reader to paste `version: 1.0.0` over it. Updated to `v0`, with how to release 1.0.0.

### 8.3 Open points

- ~~**Versioning does not fix 3.1, and adds a similar case.**~~ Fixed (2026-12-19): `npm run versions -- <address>@v<n> --default` lists every call and declared `uses` that names it without `@v<n>` and stops. `--yes` lets them move; `--pin` adds `@v<old>` to each, so the pull request shows which callers stay behind.
- **Releasing a v0 line is a manual rename** (`v0/` to `v1/`, version to 1.0.0). A `npm run versions -- <f> --release` would do it in one step.
- **An unchanged copy of a contract line fails `check`** until the change goes in, because features without `contract:` then see two lines. That is intended (the copy is its own commit, then the change), but a reviewer of the copy commit alone sees errors.
- ~~**Phase 2 and 3 are not built.**~~ Built (2026-12-19): resources, clients and libraries have line folders too. See 8.4.
- **Parent files were not version-bumped by the migration.** `platform.yaml`, `service.yaml` and the moved files kept their `version:`, because 3.5 (no bump check) is still open and the migration only moves and lists.

### 8.4 Explicit loading (2026-12-19)

The service page showed one card per line ("Register student v2", "Register student v1 · deprecated"), which the owner found cluttered, and asked for the parent to name the line it loads.

| Decision | Why |
|---|---|
| The parent lists **every** child with its line: `service.yaml` (`features`, `resources`, `libraries`), `platform.yaml` (`resources`, `libraries`), and a new root `registry.yaml` (`clients`, `libraries`) | One place answers "what does this load?", and the parent is a full table of contents. A folder it does not list is not loaded, so a new file cannot change the design without a line in the parent's diff. This also closes the last route of 3.1: an unlisted file cannot give a short reference a second meaning. |
| Contracts are **not** listed | Each feature already names its contract line with `contract: v<n>`; a service map would repeat it. |
| `status: current` is gone from files | The default is said once, in the parent. A file's status is `draft`, `live`, `deprecated` or `archived`; `current` in a file is an error that points at the map. The model still calls the listed line current, so views and checks did not need a second concept. |
| One card per feature, tagged `v2 · 2 versions` | The feature page keeps the Versions switcher; every details box names *Default named in*. |
| `npm run new` writes the file **and** its parent's entry; `npm run versions -- <a>@v<n> --default` rewrites the entry | Nobody edits a map by hand for the common cases, and the moving-references list still runs on promotion. |

`npm run migrate-versions` moved the sample (resources, libraries and clients into `v1/` or `v2/`, statuses to `live`, maps written) in its own commit.

Open:
- **`--major` does not touch the map**, so a new draft line is not listed anywhere until `--default`. That is intended (a draft cannot be the default), but the draft line is loaded only because its sibling is listed.
- **A library line that is not the default is loaded with its functions**, so `check`'s summary counts them. The `/functions` catalogue lists only the default line's functions.

## 9. Sync and async group calls, and step numbers (2026-12-20)

**Found in peer review of register v2.** Step 3 calls the group *Get Additional Data*, whose steps showed as 4 and 5.

- **Numbers came from file order, not from who runs what.** Steps 4–5 looked right only because the group sat just below step 3 in the YAML. Moved to the end of the file, they became 8–9 while still running inside step 3.
- **A call to a group could not say "don't wait".** The design had no way to describe a group that wraps async work the caller doesn't wait for.
- **A hidden rule stood in for it.** Any `effect:` but `read` on a group call meant nothing came back. Nobody reading the YAML would guess that, and the diagram didn't show it.
- **Deep links carried the number** (`#process_4_resolve-school`), so renumbering would break them.

**Fixed.**
- A call to a group may say `async: true`: start it and go on, with nothing coming back. `check` reports:
  - `gets:` on such a call (error);
  - an `out:` on the group it starts (warning);
  - a later step that needed what it would have made (error, as for any missing name);
  - `async:` on a call to anything else (error).
- `effect:` no longer means anything on a group call (warning).
- A called group's steps are numbered under the caller (3.1, 3.2), wherever the group sits and whether the call waits or not. A group called by two steps is a warning.
- Old numbered links still resolve, by the step's place in the file.
- On the diagram, lines are unchanged and sync has no mark. Async shows an amber **⇢ ASYNC** pill on the group and an async icon in the calling step's top-right corner. The design was agreed on a mock-up first.
- The cards say "waits for" or "starts … and goes on at once". The brief asks one `async` question per async call, and flags `async-no-failure-path` when the group's steps say nothing about failing.
- Tests: `tests/unit/async-calls.test.ts`.

### 9.1 Async on any call, and parallel groups (2026-12-20)

**Found while writing register v2's "Publish event".** The step sends to three channels and should not block on each, but `async:` was only allowed on a call to a group. Whether the reply waits for those publishes decides what a 201 promises, what a failure after the commit becomes, latency and the tests, so it must be written.

**Fixed.**
- `async: true` goes on any call. To a group nothing comes back; to anything else `gets:` stays as what the target answers, shown as "not waited for".
- `parallel: true` goes only on a group: its steps run side by side, each with the group's `in`, and the group waits for all of them. No `next:` inside, no step uses a sibling's result (errors). One step, or nothing to wait for, warns. `npm run export` refuses a parallel group for now.
- `async:` or `parallel:` written on a step is an error with a hint saying where it goes.
- Diagram: a teal **PARALLEL** pill with a fork icon on a parallel group; the async corner icon on any step with an async call. The brief asks an `async` question and flags `async-no-failure-path` per async call, and asks a `parallel` question per parallel group.
- Register v2's three publishes are async; the brief now asks how a failed publish is noticed.

### 9.2 A process change pushed toward a new contract line (2026-12-20)

**Found when register v3 changed only its process.** `check` refused v3 next to v2 on `POST /students` and its hint offered one way out: a new contract line. Other platform owners would then see a contract version change with nothing new in it.

**Fixed.**
- The rule stays (one operation has one handler, so two served lines on it would document two behaviours), but the message now says so, and the hint leads with the process-only path: edit in place with a minor bump, or keep the new line a draft and `--replace` the old one when it ships.
- `npm run versions -- <feature>@v<n> --replace`: for a line with the same entry and contract line as the default, makes it live and the default and archives the old line, in one step; contracts untouched. References pinned to the old line are listed, and `--yes` moves them. A line callers can tell apart is refused.
- `--major` on a feature prints how the draft is meant to end: `--replace` if callers see no change, a new contract line if they do.
- `docs/architecture-dsl.md` § 7 has a "what changed → what to do" table: the contract's version changes only when callers see a change.

## 10. Recheck on 2026-12-30

Every open item was tried again on `claude/platform-registry-app` at `5423754`.

| # | State | What changed |
|---|---|---|
| 1.1 | Fixed | `npm run diff -- <base>`: side effects, steps, calls, gaps and affected callers of a branch. CI writes it to the job summary. |
| 1.2 | Fixed | Code links came with `code-map/` (2026-12-22). A feature's tests are now linked there too, as `<feature>@v<n>#tests`. |
| 2.2 (c), (d) | Fixed | The guide says that a group belongs to its feature until it is exported, and that `fn/` is the whole difference between the two calls. |
| 2.6 | In the brief | `unnamed-feature`: a call that names only a service that answers with several features. Not in `check`: naming only the service stays allowed. |
| 2.7 | Fixed | `school/roster` is the Roster Service. Its code, `SVC-SCH-STU`, stays: other catalogues may use it. |
| 3.5 | Fixed | The diff lists files whose content changed and whose `version` did not go up; `--strict` fails on them. |
| 4.4 | Fixed | `.github/workflows/ci.yml`: check, lint, typecheck, unit tests and the diff. The e2e suite is not in it. |
| 7.1.3 | Fixed | `check` warns about a file in `layouts/` that is invalid or whose page is gone. |
| 8.3 | Fixed | `npm run versions -- <address> --release`, and `--contract --release`. |
| Group `in` | Fixed | `check` warns about a name no step takes in, and says to add a missing name to the group's `in`. It found one in register v3. |
| Home-page label overlap | Gone | All 86 e2e tests pass at `5423754`. |

Open: 2.5 for databases (pull request 28), and the two decisions, 7.1.2 and 7.2.

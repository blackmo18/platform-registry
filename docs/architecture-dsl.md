# Writing the architecture

This guide is for anyone, person or AI assistant, who adds to or changes the files under `architecture/`. It covers how to declare each part of a system and how to connect the parts, and lists the rules `npm run check` enforces. The [reference](#reference) at the end lists every key and allowed value. `npm run docs` generates it from the same schemas `check` uses, so it is always current.

Workflow:

1. Create the file with `npm run new -- <kind> <address>`. It goes in the right folder, with the right header.
2. Fill it in. With the VS Code YAML extension, `schema/*.schema.json` gives autocomplete and inline errors.
3. Run `npm run check` until it reports `0 error(s), 0 warning(s)`.
4. Open the page in the app and check the diagram reads the way you meant.
5. For a feature, run `npm run context -- <feature address>` and read its **Gaps to resolve in review**. See [Using the registry as context](using-as-context.md).

### Create a feature with its contract

Add `--entry` to say how a feature starts. The command writes the feature, its contract and anything else the entry needs, and the result passes `npm run check` straight away.

```sh
npm run new -- feature fees/payments/refund --entry http:post
```

| `--entry` | Contract | Also creates or updates |
|---|---|---|
| `http:<method>` | operation in `api.openapi.yaml` | |
| `grpc` | rpc in a `.proto` | |
| `cron`, `cron:"0 3 * * *"`, `every:15m` | none | `outcome` |
| `queue`, `queue:<broker>` (default `sqs`) | channel in `asyncapi.yaml` | queue, dead-letter queue, service `uses`, `outcome` |
| `topic`, `topic:<broker>` (default `kafka`) | channel in `asyncapi.yaml` | topic, service `uses`, `outcome` |
| `webhook` with `--from <sender>` | operation in `api.openapi.yaml` | `outcome` |
| `fn` | none: the feature has a function and no endpoint | |

| Option | What it does |
|---|---|
| `--create-parent` | Creates the platform and service too, if they are missing. Ones that exist are left alone. |
| `--path <route>` | The route for `http` and `webhook`, such as `/students/{id}`. Default `/<feature-id>`. |
| `--from <channel>` | With `queue` or `topic`: consumes an existing channel, so no new contract or resource is made. |
| `--dry-run` | Lists what would change and changes nothing. |

It never overwrites: a feature, operationId, route, rpc, channel or resource that is already there stops the command before anything is written. Contracts start with a single `id` field for you to replace.

A mistyped platform or service name with `--create-parent` creates a new one, so check the list of created files.

## 1. The model

```
platform ─┬─ service ─┬─ feature ── steps ── calls ──▶ anything below
          │           ├─ function (the service's own code)
          │           ├─ resource  (service level: its features only)
          │           ├─ library ── function   (service level: its features only)
          │           └─ contracts/v<n>/: api.openapi.yaml · *.proto · asyncapi.yaml
          ├─ resource (database, queue, topic, cache, external)
          └─ library ── function   (platform level: its services only)
library ──── function (global level: every platform)
client ───── uses client-facing services

landscape = every platform, with its clients and global libraries
```

### Terms

Everything here together is the **landscape**: a set of platforms. A platform is made of services, and services call each other inside a platform or across platforms.

| Term | What it means here |
|---|---|
| **landscape** | All the platforms, with the clients and shared libraries around them: the home page |
| **platform** | A product area owned by one team, made of one or more services |
| **service** | A part of one platform with its own owner, features and contracts, usually deployed on its own |
| **entry point** | Any way to start a feature: an endpoint, an entry function, or both (one of each at most). A service's entry points are those of its features |
| **endpoint** | A way in from outside the service: HTTP, gRPC, message, schedule or webhook |
| **entry function** | `entry.fn`: the function that runs a feature, called directly in code by its own service only |
| **facing** | Who may call a service's endpoints: `internal`, `platforms` or `client` |

- **"Microservice" is not a level.** It says how a service is deployed, not what it is, so write `service` whether it runs alone or shares an app, and say how it runs in `runtime:`. The landscape is a set of platforms, never "a set of microservices".
- **Services share in two ways only.** To use another service, call one of its endpoints. To share code, put it in a library. So a function is either a service's own, or in a library.

Why: `internal` and `public` used to mean one thing on a service and another on a function, and a service could be entered two ways with two sets of rules. Now one key, `facing`, says who may call a service, and a library's level says who may use its functions.

### Kinds

| Kind | What it is | Lives in |
|---|---|---|
| platform | A product area owned by one team, such as the School Directory | `platforms/<p>/platform.yaml` |
| service | A part of one platform with its own owner, features and contracts, usually deployed on its own | `platforms/<p>/services/<s>/service.yaml` |
| feature | One thing a service does, from how it starts to what it produces | `platforms/<p>/services/<s>/features/<f>/v<n>/feature.yaml`, one folder per major line (see [Versions](#7-versions-and-explicit-loading)) |
| function | A piece of code important enough to draw | `.../services/<s>/functions/<fn>.yaml`, or `<library folder>/functions/<fn>.yaml` |
| library | A package of functions, at the level it is shared at | `libraries/<l>/v<n>/`, `platforms/<p>/libraries/<l>/v<n>/` or `.../services/<s>/libraries/<l>/v<n>/`, each with `library.yaml` and `functions/` |
| resource | Something a platform or service owns but did not write: a database, queue, topic, cache, or outside system | `platforms/<p>/resources/<r>/v<n>/resource.yaml`, or `.../services/<s>/resources/<r>/v<n>/resource.yaml` for the service's own |
| client | An app people use, such as a web app or portal | `clients/<c>/v<n>/client.yaml` |
| event | A message channel. It is never its own file: it comes from `contracts/v<n>/asyncapi.yaml`, or from OpenAPI `webhooks:` | — |

The folder decides what a file belongs to. A feature in `platforms/school/services/roster/features/` belongs to service `school/roster`, and no key inside the file can say otherwise.

**Explicit loading.** Features, resources, libraries and clients are only loaded when their parent file lists them, with the line to load (see [Versions](#7-versions-and-explicit-loading)): `service.yaml` lists its `features`, `resources` and `libraries`; `platform.yaml` its `resources` and `libraries`; and the root `registry.yaml` the `clients` and global `libraries`. A folder its parent does not list is an error, so a new file never changes the design without a line in its parent's diff. `npm run new` writes both.

```
architecture/
  registry.yaml                        # clients: { parent-portal: v1 }   libraries: { shared: v2 }
  platforms/fees/
    platform.yaml                      # resources: { payments-db: v1, payment-events: v1, … }
    resources/
      payments-db/v1/resource.yaml
      payment-events/v1/resource.yaml  # topic, broker: kafka
      payment-provider/v1/resource.yaml   # external
    services/payments/
      service.yaml                     # features: { create-payment: v1, payment-confirmed: v1 }
      contracts/v1/
        api.openapi.yaml               # HTTP operations and outbound webhooks
        asyncapi.yaml                  # message channels
      features/create-payment/v1/feature.yaml
      features/payment-confirmed/v1/feature.yaml
    services/ledger/
      service.yaml
      contracts/v1/ledger.proto        # gRPC
      features/post-entry/v1/feature.yaml
  libraries/shared/v2/
    library.yaml
    functions/validate-uuid.yaml
  clients/parent-portal/v1/client.yaml
```

Every file starts with the same five keys:

```yaml
# yaml-language-server: $schema=../../../schema/platform.schema.json   ← added by npm run new
apiVersion: registry/v1
kind: platform          # must match the folder
id: fees                # kebab-case; must match the file or folder name
version: 1.0.0          # semver; bump it when you change the file
name: Fees Platform     # what boxes and cards show
```

## 2. Addresses

Every reference between files is an address. Addresses are also the app's URLs: `school/roster/enroll` opens at `/platform/school/service/roster/feature/enroll`.

| Address | Points at |
|---|---|
| `fees` | platform |
| `fees/payments` | service |
| `fees/payments/create-payment` | feature |
| `fees/payments/fn/map-payment` | function of a service |
| `fees/payments/ev/payment-recorded` | event: channel `payment-recorded` in that service's `asyncapi.yaml` |
| `fees/res/payments-db` | resource of a platform |
| `student/student/res/registration-locks` | resource of a service |
| `lib/shared` · `lib/shared/validate-uuid` | global library · its function |
| `student/lib/student-shared` · `student/lib/student-shared/school-day` | platform library · its function |
| `student/student/lib/student-rules` · `student/student/lib/student-rules/check-age` | service library · its function |
| `client/parent-portal` | client |

Inside a platform you may write less:

- `payments-db` is a bare id. It is looked up as a resource (the service's own, then the platform's), then a function or event of the current service, then a service of the platform, then a platform. When it fits more than one of these, `check` warns and names each with its explicit form, because adding a file could otherwise change what it means. A queue named after the channel it carries is the usual case: write `res/roster-inbox` for the queue and `ev/roster-inbox` for the channel.
- `fn/x` and `ev/x` mean the current service's function or event.
- `res/x` and `lib/l/fn` look in the nearest level first: the current service, then its platform, then (libraries only) the global `libraries/` folder.
- Anything in another platform needs the full address, for example `student/student` or `fees/res/payment-events`.

If an address names nothing, `check` reports the file it expected, the closest real address ("did you mean"), and the `npm run new` command that creates it.

## 3. Declaring each kind

### Platform

```yaml
kind: platform
id: fees
version: 1.0.0
name: Fees Platform
code: PLT-FEE-003            # optional catalogue code, shown on cards
owner: Finance team
repo: github.com/example-org/fees
description: Takes school fee payments from parents and keeps the ledger.
```

A platform with no services is an error, so create it together with its first service.

### Service

```yaml
kind: service
id: payments
version: 1.0.0
name: Payments Service
facing: client               # who may call its endpoints: internal · platforms · client
owner: Finance team
runtime: Kotlin · Spring Boot 3
provides: fee payments for parents   # labels the line on the home page when another platform uses it
description: Starts fee payments and records each paid fee.
uses:                        # everything it depends on; draws the service page and the home page
  - to: payments-db
    how: read / write
  - to: ledger
    how: gRPC · post ledger entries
  - to: student/student      # another platform: full address
    how: check student exists
```

`facing` says who may call the service's endpoints. Each value includes the ones above it:

| `facing` | Who may call it | Lane on the platform page |
|---|---|---|
| `internal` | services of its own platform | Internal services |
| `platforms` | services of other platforms too | Platform-facing services |
| `client` | client apps too | Client-facing services |

It says nothing about the protocol: an internal service may have HTTP endpoints, and a client-facing one gRPC. It is only about calls. A webhook an outside system sends, and messages read from another platform's queue or topic, need no wider `facing`.

`uses` is the service's dependency list, the bird's-eye view. The calls inside its features (section 5) are the detailed view. Keep the two in step: anything a feature calls should be in `uses`.

### Feature

A feature has three parts: how it starts (`entry`), what it does (`processes`), and, for entries that send no reply, how it finishes (`outcome`).

```yaml
kind: feature
id: create-payment
version: 1.0.0
name: Start a payment
summary: A parent starts paying a fee; the provider gives back a checkout page.
entry:
  http: createPayment        # an operationId in the service's contracts/v<n>/api.openapi.yaml
processes:
  - group: Check the request          # optional: draws these steps in one numbered box
    steps:
      - id: validate-input
        kind: validation
        label: Validate input
        does: Checks the ids, a positive amount and a known currency.
        in: [request]              # payload names: what it takes, checked against what comes before
        out: [ValidRequest]        # what it hands on
        rules:
          - amount > 0
        calls:
          - to: lib/shared/validate-uuid
            sends: studentId
            gets: ok | 400
  - id: save-pending
    kind: persistence
    label: Save pending payment
    calls:
      - to: payments-db
        sends: INSERT payments (status = pending)
        gets: paymentId
```

Inputs, outputs and error codes are never written in the feature. They come from the contract `entry` names, so you change them in the contract. That covers the function in `fn` too. The one exception is a feature whose entry is only `fn`: it has no contract, so it writes them itself.

#### Entry: how a feature starts

`entry:` holds one of these, and optionally [`fn`](#a-features-function-entry-fn) next to it. `fn` alone is a feature with no endpoint:

| Entry | Written | Looks up | Shows |
|---|---|---|---|
| HTTP | `http: createPayment` | operationId in `api.openapi.yaml` | method, path, auth, request, response, errors |
| gRPC | `grpc: Ledger.PostEntry` | `Service.Method` in a `.proto` file of the service | request and response messages, streaming |
| Message | `message: fees/payments/ev/payment-recorded` | a channel in some service's `asyncapi.yaml` | payload, broker, who publishes it, the queue or topic carrying it |
| Schedule | `schedule: { cron: "30 3 * * *", timezone: Europe/London }` or `schedule: { every: 15m }` | nothing: the clock starts it | the schedule in words ("Every day at 03:30") |
| Webhook | `webhook: { operation: providerEvents, from: fees/res/payment-provider, event: payment.succeeded, signature: …, sender-retries: … }` | the receiving operationId in `api.openapi.yaml` | payload, sender, signature, the status we answer |
| Function | `fn: { name: findStudent }`, plus `input` and `output` when it stands alone | nothing | the function between the endpoint and the feature, and which features and functions call it |

An inbound webhook could also be written as `http:`. Use `webhook:` when another system calls you: the diagram then shows who sends it, how the request is verified, and what the sender does if you fail.

#### Outcome: entries that send no reply

An HTTP or gRPC caller learns the result from the response. A message, a schedule or a webhook gets no reply worth drawing, so its feature shows an **Outcome** box instead. Some rows come from the contract: an SQS `redrivePolicy` gives retries and a dead-letter queue, a Kafka `groupId` gives the consumer group, and a webhook gives its status code. Declare the rest:

```yaml
outcome:
  ack: after commit-offset            # on-receive · on-success · after <step-id>
  retry: { attempts: 5, backoff: 30s }
  dead-letter: res/notify-dlq         # a queue or topic resource
  idempotency: paymentId              # a field of the payload
  overlap: skip                       # schedules only: skip · queue · allow
```

Every feature also gets a **Side effects** box: what it publishes to an event, queue or topic, and what it creates, updates or deletes, in a database or cache, in another service or in an outside system. Reads are left out. You never write Side effects. It is worked out from the steps' calls (see [Call effects](#call-effects)), so it cannot fall out of date.

#### Process flow: chaining steps and groups

By default, steps run top to bottom in the order written, and a feature without `next:` means exactly that. To branch or skip ahead, give steps ids and link them with `next:`. **`next:` only names steps.** A group is never linked to: a step starts it by *calling* it, like a function (`calls: - to: <group id>`). Loops are not allowed (see the rules below).

**Three rules decide where the flow goes.**

1. **A call always comes back.** A step that calls a group goes on once the group is done. So a group that replies to the client (has a `response` step) can't be called: the reply would end the request and the call could not come back (error). To end the request on a condition, branch to the reply step instead.
2. **A reply ends the request.** A `kind: response` step with no `next:` stops the process, so you don't write `next: end` after it, and nothing written below it runs on into it.
3. **A branch is `next: when`, like Kotlin's `when`.** Its arms are tried top to bottom and the first that holds wins. Each arm is one line, `<condition> -> <step>`; the last may be `else -> <step>`. An arm can't say `-> end`: to stop, name a last step that has `next: end`. `on: <call id>` names the call of this step whose answer the arms match, so `1 row -> reject-duplicate` reads "when student-db answers 1 row". `else` is optional: without it, when no condition holds, the flow goes on to the next item, as with no `next:` at all. The details box and the brief name that path, and the diagram draws it only when it leads to another column.

```yaml
next:
  on: lookup                     # optional: the id of one of this step's calls
  when:
    - 1 row -> reject-duplicate
    - else -> add-school-details # last; goes where nothing above holds
```

You may type `then` instead of `->` (`- 1 row then reject-duplicate`): it reads the same, `check` warns, and **`npm run tidy`** rewrites it to `->` so every file reads alike (`npm run tidy -- --check` changes nothing and fails if an arm would change, for CI). Quote an arm whose condition has `: ` in it (`- "status: taken -> reject"`), and remember that ` #` starts a comment. An arm that needs `pass:` is a one-key map: `- 1 row -> reject-duplicate: { pass: [idNumber] }`. The arms are a list, not a map, because a map would reorder keys that look like numbers and "first match wins" would break. The registry reads YAML 1.2, where `on` is a plain key; YAML 1.1 tools such as PyYAML read a bare `on` as `true`, so quote it (`"on": lookup`) if one of those must read these files.

A plain list, `next: [{ to: <step> }]`, is a jump: it always goes there. A list with two or more targets runs them all, which is rarely what's meant, so `check` warns and suggests a branch, or a parallel group to run them side by side. A `when:` on a list entry is the old form of a branch and is an error, with the arm to write instead.

**A group works like a function, but belongs to its feature.** Only steps of the same process can call it, and it becomes a function of the service only once it is [exported](#final-groups-and-exporting-them-to-a-function). It can take something in (`in:`, its parameters), return something (`out:`), or do neither. Its steps run inside it. A step that calls a group goes on once the group is done, and gets the group's `out` added to what it has. A group that some step calls is not part of the order of the process, and nothing in it links out: it returns to the step that called it. A group nothing calls is just the steps in it, drawn in one box, and runs in order; a step in it may `next:` out to a step outside it.

**Waiting or not: sync, async and parallel.** Whether a step waits for what it calls is an architecture decision, so it is written, never left to the code. It decides what a reply promises (a 201 after a publish nobody waited for only says the student is saved), what a failure after the database commit turns into (a 5xx for a saved student, or nothing anyone sees), how long the reply takes (the slowest call, or only the ones waited for), and which tests to write. There are three ways to write it:

| Written | Who waits | Is `gets:` received? |
|---|---|---|
| a plain call | the step waits for it | yes |
| `async: true` on a call | nobody: the step starts it and goes on | to a group: no, and `gets:` is an error. To anything else: no, `gets:` only says what the target answers |
| a call to a group with `parallel: true` | the step waits for all of the group's steps, which run side by side | yes, the group's `out` |

`async: true` on the call that starts a parallel group runs its steps side by side and nobody waits for any of them.

```yaml
# sync (the default): 3 waits for StudentRecord
- id: add-school-details
  out: [StudentRecord]
  calls:
    - to: get-additional-data
      sends: "{ request }"
      gets: StudentRecord

# async on a group: 3 starts it and goes on; nothing comes back
- id: add-school-details
  calls:
    - to: get-additional-data
      async: true
      sends: "{ request }"        # no gets:, and the group has no out:

# async on any other call: 5 publishes and goes on; Respond doesn't wait for the broker
- id: publish-event
  calls:
    - to: student-events
      async: true
      sends: student.registered { studentId, schoolId, occurredAt }
      gets: ack { partition, offset }   # what it answers; nobody waits for it

# parallel: a group whose steps run side by side; it is done when all have finished
- group: Publish events
  id: publish-events
  parallel: true
  in: [SavedStudent]
  steps:
    - id: to-student-events
      in: [SavedStudent]
      calls: [{ to: student-events, gets: "ack { partition, offset }" }]
    - id: to-notifications
      in: [SavedStudent]
      calls: [{ to: notifications-topic, gets: MessageId }]
```

- `async: true` goes on a call, any call. Written on a step it is an unknown key (error), with a hint to put it on the call.
- An async call to a group has no `gets:` (error), and the group it starts has no `out:` (warning): nobody would receive it. A later step that takes in a name only the async group makes doesn't get it (error, like any missing name).
- An async call to anything else may keep its `gets:`: it says what the target answers, and the details box shows it as "not waited for". Its `effect:` and the feature's Side effects work as for any call.
- `parallel: true` goes only on a group: a group is a function, and a parallel group is a function that runs its steps side by side. Written on a step it is an unknown key (error), with a hint to use a group.
- Parallel is not async. The steps start together, and the group still waits for all of them (a join) before its caller goes on. Each step starts with the group's `in`, so none can take in what a sibling makes (error, like any missing name), and none says `next:` (error: there is no order inside). The group's `out` names the step each result comes from, as for any group.
- A parallel group with one step (nothing runs side by side), or whose every call says `async: true` (nothing is waited for), is a warning. For the second, drop `parallel:` and call the group with `async: true`.
- An `async: true` call inside a step of a parallel group is not waited for, even by its step: the group can finish while it still runs.
- `npm run export` refuses a parallel group for now: a function's process has no parallel yet, so its steps would run one after another.
- Nobody waits for an async call, so a failure there goes unseen unless the design says what happens. Say it in the step's `rules`, `does` or the call's `gets` (retried from an outbox, logged, alerted, sent to a dead-letter queue). The brief asks for that when they don't. To hand work to another service with retries and its own failure handling, publish a message and handle it in its own feature.
- `effect:` doesn't apply to a call to a group (warning). It used to stop the group's `out` from coming back; write `async: true` for that now.
- **On the diagram:** lines look the same in every case, and sync has no mark. A group started with async shows an amber **⇢ ASYNC** pill. A step with any async call shows an async icon in its top-right corner, and its details say "Starts Get Additional Data in the background…" or "Publishes to student-events without waiting (it answers ack { partition, offset }, but nobody waits for it)". A parallel group shows a teal **PARALLEL** pill with a fork icon (two arrows leaving one bar), and its steps keep their numbers (5.1, 5.2) though they have no order between them: the pill says so, and each step's details say "Runs side by side with …".

**Step numbers follow who runs what, not where a step sits in the file.** Steps on the main path (alone, or in a group no step calls) count 1, 2, 3… in file order. The steps of a called group go under the step that calls it: 3.1, 3.2, whether the call waits or not and wherever the group sits in the file. Calls nest on (3.2.1). A group called by more than one step has no single place, so `check` warns and numbers it under its first caller. Links to a step use its id (`#process:<id>`); old `#process_<n>_<id>` links still work.

```yaml
processes:
  - group: Input validation
    id: input-validation                # optional; defaults to the title as kebab-case
    steps:
      - id: validate-input
        kind: validation
        label: Validate input
        in:  [request]                  # payload names, checked against what comes before
        out: [ValidRequest]
      - id: check-duplicate
        kind: persistence
        label: Check duplicate
        in:  [ValidRequest]
        out: [ValidRequest]
        calls:
          - to: student-db
            id: lookup                  # named, so the branch can say whose answer decides
            sends: SELECT WHERE idNumber = :idNumber
            gets: 0 rows → ok · 1 row → 409
        next:
          on: lookup                    # the arms match this call's answer, tried top to bottom
          when:
            - 1 row -> reject-duplicate
            - else -> add-school-details  # the item below, in this column: no line, the order shows it
  - id: add-school-details
    kind: processing
    label: Add school details
    in:  [ValidRequest]
    out: [StudentRecord]
    calls:
      - to: get-additional-data         # a group of this process: it runs, then this step goes on
        gets: StudentRecord             #   (async: true would start it and go on, with nothing back)
  - group: Get Additional Data
    id: get-additional-data
    in:  [ValidRequest]                 # what its steps start from: what the calling step has
    out:                                # what it returns to the step that calls it,
      StudentRecord: build-record       #   each result with the step of this group that puts it out
    steps:
      - id: resolve-school              # in: [ValidRequest]          out: [School]
      - id: build-record                # in: [ValidRequest, School]  out: [StudentRecord]
  - group: Persistence and Response
    id: persistence-and-response
    in: [StudentRecord]
    steps: …                            # its last step, Respond, replies: that ends the request,
                                        #   so nothing runs on into the step below
  - id: reject-duplicate                # a step on its own, reached only by the branch
    kind: response                      # a reply ends the request: no next: end needed
    label: Reject duplicate
    in: [idNumber]
```

| Key | On | Means |
|---|---|---|
| `id` | step (required), group (optional) | Unique across the feature's steps **and** groups. `next:` (steps), `calls:` (groups), `ack: after` and links (`#process:<id>`) name it. A group's id defaults to its title in kebab-case; write it anyway, so renaming the title doesn't break links. |
| `in` | step, group | What it needs: a list of whole payload names (`[ValidRequest, School]`), checked against the flow. `request` or `message` is what the entry hands the first step, with the entry's input fields. A step that needs one field of a payload takes the whole payload in, and its `does:` says which field. Text instead of a list is a warning. |
| `out` | step | What it hands on: a list of payload names. Only the last steps, whose result is the reply, may say it in words (`out: 201 Created with the Student`). An `out` nothing after it takes in is a warning, so leave it out (a call's `gets:` still says what comes back). |
| `out` | group | Its return value, as a map from each result to where it comes from: `{ StudentRecord: build-record }` names the step of the group that puts it out; `{ ValidRequest: in }` passes one of the group's own `in` through. The step that calls the group, and what comes after that step, get what was there before plus these names. When two steps put out the same name, the map says which one is returned. |
| `next` | step | `end`; a jump, `[{ to, pass? }]`; or a branch, `{ on?, when: [<condition> -> <step>, …, else -> <step>] }` (see the three rules above). Several senders naming one target are a join. A link may not lead back to where it came from. Without `next:` it goes to the item after it, unless the step is a reply, which ends the request. |
| `next` | group | Only `end`: the process stops after the group. A group never links to a step or group. |
| `final` | group | `true`: settled, not to be changed for a while. It shows a **FINAL** tag and can be exported to a function (below). |
| `to` | link | A step id in this feature. To start a group, call it from a step: `calls: - to: <group id>`. |
| `when` | link | The condition, in words. Always shown on the line. |
| `pass` | link | What goes along this link. Defaults to everything available. Shown when the line is lit. |

**What the app and the brief work out from `in` and `out`.** For each name a step or group takes in, who makes it: the entry, an earlier step, or the group's own `in`. Nothing is written for it.

- The details box of a step or group shows it under **How it works**, as a ladder or a table: what comes in and from whom, each step or call in order (with an icon for an async one), and what goes out and to whom. A branch adds a **Next** table: each condition and the step it leads to.
- A step or group whose `in` or `out` is written as text gets a sentence instead of the ladder.
- A written `next:` link without `pass:` shows, when lit, the names its receiver gets from its sender.
- The brief lists the same under **Data flow**, and asks one `dependency` question per name a step gets from an earlier step, and one `async` question per async call.

**Payload names** start with a letter and use letters, digits, `.`, `-` or `_`. The entry provides `request` (`message` for a message entry) and each field of the request, so the first step can take in `[request]` or `[idNumber]`.

**What is available** at a step is the entry's payload plus the `out` of everything before it, on *every* path that reaches it. Where two paths join, only what both hand on is available. A group's `in` is what its steps start from: its first step sees only those names, and each later step sees them plus what the steps before it put out.

**How it's drawn.** The process reads left to right by calls. What a written `next:` link reaches sits one column to the right of what links to it (step a → step b → step c gives three columns; a step that calls a group puts the group one column to its right). Top to bottom stays the written order, whatever the column, so the process steps right and down like a staircase and the lines from a step to its dependencies never cut through another column. What simply follows in the written order stays in its column, so a feature without `next:` is one column, as before. Only the first column hangs off **Process**; written links are drawn dotted and coloured like dependency lines (by the kind of the step they point at, or of a box's first step), from the sender's right into the target's left (a box at its title). The default order is not drawn, because the numbering already shows it. Selecting anything lights the chain of links back to the first column. A box shows its `in → out` under its note and a ↗ count of its side effects. A step or group with `next: end`, or that replies (a `response` step, or a group ending in one), shows an **ends** tag. A branch's arms are drawn with their conditions as labels and `else` as "else"; an `else` or fall-through (a branch without `else`) that goes to the item below it in the same column has no line, because the numbering already shows that order. If its target sits in another column it is drawn (labelled *else* or *otherwise*), and it never moves its target's column. A final group shows **FINAL**, and **⇄ fn** when a function of the service can replace it. A group started with `async: true` shows **⇢ ASYNC**, a parallel group **PARALLEL** with a fork icon, and a step with any async call an async icon in its top-right corner. Select a step or group to light its links and what they reach; its details list **Next** and **Comes from**, or **Calls** and **Called by** for a call to a group. Among groups, a step in no group stands on its own.

#### Design patterns: how the code behind a step is arranged

`pattern:` on a step or a group names a design pattern, why it was chosen, and who plays each role. It never changes what happens; the flow says that.

```yaml
pattern:
  use: strategy
  why: Each member type works out the date its own way.
  roles:
    strategy: loan-period
    variant: [child-period, adult-period, staff-period]
```

On a group, the variants of a strategy or template method are its steps. Steps run in order, so say how the variants relate: a branch that picks one, or `parallel: true` when each does its own share. When a type or setting picks the variant inside the code, use one step with the variants as parts, as above.

A role is played by a step of the group, a call of the step, or a **part**: something only the code has, such as an interface. A part has a design name in kebab-case and its own line in `code-map/`, `<feature>@v<n>#<step or group>/<part>`. The [reference](#patterns) lists the roles of each pattern.

`style:` in `service.yaml` does the same for the whole service: `mvc` or `ports-and-adapters`. Its layers are linked as `<platform>/<service>#<layer>: <folder>`.

The step shows a dotted tag, and the brief has a **Patterns** section that guides the builder. Nothing here checks the code against it: that is up to the project that owns the code. To choose one, read [patterns.md](patterns.md).

#### Source code: where a step is written

The architecture files never mention files or functions. Links live in `code-map/`, next to `architecture/`, one line per address:

```yaml
# code-map/student/student.yaml
student/student/find@v1: src/find/handler.ts#findStudent                                   # a feature
student/student/find@v1#query-students: src/find/repository.ts#StudentRepository.search    # a step or group
student/student/fn/get-additional-data: internal/data.go#(*Repo).Additional                # a function
student/student/find@v1#validate-query: [app/find.py#validate, app/find.py#LIMITS]         # several places
student/student/find@v1#tests: test/find.test.ts                                           # the feature's tests
```

- **The address** is the one used everywhere else, with `#<step or group id>` for a part, or `#tests` for a feature's tests (a step or group with the id `tests` keeps that address for itself). Features and library functions always name their line (`@v1`), so a link stays with it when another line becomes the default. Platforms, services and resources can't be linked: they have `repo:` or no code of their own.
- **The place** is `path#symbol`. The path starts from the folder that `repo:` names (`host/owner/name[/folder]`, or `host/group/sub/name//folder` for nested groups), taken from the function's library, else the service, else the platform. What follows the first `#` is the symbol, written as the language writes it; leave it out for a whole file. Line numbers, absolute paths, `..` and URLs are errors.
- **Which file** doesn't matter to the loader. `code set` keeps one per service, and one per global library in `code-map/libraries/`.

`check` warns about an address that no longer exists (after a rename, say), an address linked twice, and links with no usable `repo:`. A link never changes a diagram, a version or a final function's fingerprint. `npm run versions -- <feature> --major` copies the links to the new line.

For code that is only on your machine, make up a name with a dot in it, such as `repo: my-pc.local/me/student`, and give the folder with `--repo`: the lookups read local files only. The app then shows the path without a link.

It shows as **Source code**, and a feature's tests as **Tests**, in the details box, as a link on GitHub, GitLab and Bitbucket and as a path elsewhere. `code:` on a platform or service is something else: its catalogue code (`SVC-STU`).

`npm run -s code -- set`, `where`, `find` and `verify` write and use the links; see [Using the registry as context](using-as-context.md#finding-the-code-of-a-step).

#### Final groups and exporting them to a function

When a group is settled and shouldn't be touched for a while, mark it `final: true`. Its details then show the export command with **Copy**:

```bash
npm run export -- student/student/register get-additional-data [--dry-run]
```

The command creates `services/<service>/functions/<group id>.yaml` and **changes nothing else**: the feature keeps its group. The new function has:
- the group's id, and its title in camelCase as `name`; the group's description;
- a `signature` from the group's `in` and `out` (`[ValidRequest]` → `validRequest: ValidRequest`);
- its steps as `processes:`, copied as written, comments included. A step's links out of the group are left out, because where the feature goes after the group is the feature's business;
- `final: { since, fingerprint }`.

It refuses, writing nothing, when the group isn't final, the feature file has errors, a function with that id already exists, a step links both inside and out of the group, or the group has a `response` step: that step answers the feature's caller, and a function only returns to whoever calls it.

**Swapping.** While the group and the function have the same steps, `in` and `out`, the group shows **⇄ fn**. Its details offer **Replace with a call**. For a group that a step calls, that is the line `- to: fn/<id>`, to put in place of `- to: <group id>` in the calling step, after which you remove the group. For a group run in order, it is a step with the group's id that calls `fn/<id>` and carries the group's `in`, `out` and its steps' links out, ready to paste in the group's place. **The prefix is the whole difference:** `to: get-additional-data` runs this feature's own group, and `to: fn/get-additional-data` runs the service's function, which other features share. In a review, read a line that gains or loses `fn/` as a change of what runs. You swap when you choose. If either side changes, the tag goes away and the details say what differs. Until you swap, the group is what runs, so it is held to the same promise as its function: while the group is `final` and the function is frozen (`final:`), `check` warns at the group when they no longer match, as it warns at the function when the function changes. A `deprecated` or `archived` line isn't held to this: it keeps describing what it served. Make the same change on the other side and `npm run freeze`, undo it, or swap. A group that isn't final, or a function without `final:`, is not reported, since two things may share a name on purpose.

**Frozen functions.** `npm run check` warns when a function with `final:` no longer matches its fingerprint. Bump its `version`, then accept the change with `npm run freeze -- <function address>`, which writes a new `since` and fingerprint (and freezes a function that has no `final:` yet). Delete the `final:` block to unfreeze. Comments, `version` and `final` itself don't count as changes.

### Function

```yaml
kind: function
id: validate-uuid
version: 2.1.0
name: validateUuid
type: util                   # function · util · class
visibility: public           # library functions only: public · private
essential: true              # draw it as a special node everywhere it is used
description: The one place uuids are validated. Every id from outside must pass through it.
signature:
  input:
    - { name: value, type: string }
  output:
    - { name: ok, type: boolean }
  throws: [INVALID_ID]
```

A function is either a **service function**, in the service's `functions/`, or a **library function**, in a library's `functions/`. Only its own service may call a service function, so it takes no `visibility`. To share one, move it to a library. A library function must say `visibility`: see [Levels](#levels-who-may-use-a-library-or-resource).

You can keep the signature in a separate `<name>.contract.yaml` file next to `service.yaml` or `library.yaml`, and point at it with `contract: <name>.contract.yaml#validateUuid` in place of `signature:`. The contract file holds `signatures: { <name>: { input, output, throws } }`.

Mark a function `essential` only if everyone working on the system must know it exists, such as validation, money rounding or auth checks. If too many functions are essential, the marker stops meaning anything.

A **service** function may also have `processes:` (the same steps and groups as a feature), and `final:`. Its page then draws it like a feature: its signature on the left and its steps on the right. Its process starts from its parameters, by name or by type. A step that calls it takes on what it publishes or writes, so the feature's **Side effects** box still shows it after a swap. `npm run export` writes such functions from final groups.

### Library

```yaml
kind: library
id: shared
version: 2.1.0
name: Shared validation
module: "@example/validation"
owner: Platform team
description: Validation helpers every service must use.
```

Its functions go in `functions/` inside the library folder. A library with no functions is a warning.

### Levels: who may use a library or resource

Where you put the folder decides who may use it. The file itself is the same at every level.

| Level | Library folder | Resource file | May be used by |
|---|---|---|---|
| global | `libraries/<l>/v<n>/` | — | every platform, service and feature |
| platform | `platforms/<p>/libraries/<l>/v<n>/` | `platforms/<p>/resources/<r>/v<n>/resource.yaml` | libraries: the platform's own services and features. Resources: anyone, since other platforms read its topics and queues |
| service | `platforms/<p>/services/<s>/libraries/<l>/v<n>/` | `platforms/<p>/services/<s>/resources/<r>/v<n>/resource.yaml` | the service and its own features only |

```
platforms/student/
  libraries/student-shared/v1/         platform level: Student and Reporting may both call schoolDay
    library.yaml
    functions/school-day.yaml
  services/student/
    functions/build-student-record.yaml   the service's own function: only Student may call it
    libraries/student-rules/v1/        service level: only Student's features may call checkAge
      library.yaml
      functions/check-age.yaml
    resources/registration-locks/v1/resource.yaml   service level: only Student's features may use it
```

A step calls them the same way at every level: `to: lib/student-rules/check-age` or `to: res/registration-locks`. The nearest level wins.

A library function's `visibility` says whether that reaches outside the library:
- `public`: anyone the level allows
- `private`: the library's own code only, so no step may call it

A service's own functions have no level and no `visibility`: only that service may call them.

What each page shows follows the same rule:
- Service-level libraries, resources and service functions appear on their service's page, on the feature pages that use them, and on their own function page. They never appear on the platform page, the home page or in `/functions`.
- Platform libraries get a "Platform libraries" lane on their platform page.
- Only global libraries appear on the home page and in `/functions`.

### Resource

```yaml
kind: resource
id: payment-events
version: 1.0.0
name: payment-events
type: topic                  # database · queue · topic · cache · external
broker: kafka                # queues and topics only
detail: 6 partitions · keyed by studentId
events:                      # queues and topics: the channels they carry
  - fees/payments/ev/payment-recorded
```

**An SQS queue subscribed to an SNS topic** (or to an EventBridge bus) lists the topic's channel in its own `events:`. The topic lists the same channel, and the feature that reads the queue has that channel as its `entry: { message: … }`. Say in `detail` whether raw message delivery is on: with it the queue's message is the event itself, without it the event is text inside SNS's envelope, and the code that reads it differs.

An `external` resource is a system outside your platforms, such as a payment provider or an SMS gateway. It needs a `url`, or a `ref` to the platform or service it really is, if that is modelled here.

### Client

```yaml
kind: client
id: parent-portal
version: 1.0.0
name: Parent portal
detail: Web and mobile app · parents
uses:
  - to: fees/payments        # client-facing services only
    how: HTTPS
```

## 4. Contracts

Contracts sit in the service's `contracts/v<n>/` folder, one folder per major line, in their standard formats and with their standard file names, so the code generators and linters you already use keep working on them. A service with one line needs nothing more; with several, each feature names its line with `contract: v<n>` (see [Versions](#7-versions-and-explicit-loading)).

| File | Format | Gives |
|---|---|---|
| `api.openapi.yaml` | OpenAPI 3.x | operations for `entry: http` and `entry: webhook`; `webhooks:` for outbound webhooks |
| `<any>.proto` | proto3 | rpcs for `entry: grpc` (any number of files per service) |
| `asyncapi.yaml` | AsyncAPI 3 | channels, which become events at `<p>/<s>/ev/<channel-id>` |
| `<name>.contract.yaml` | `signatures:` | function signatures for `contract:` |

**OpenAPI.** Every operation needs an `operationId`. `x-auth` gives the auth row, and `x-type` on a schema overrides the type shown. A response with no body (202, 204) marks the entry as one that sends no reply.

**Outbound webhooks.** Add an OpenAPI 3.1 `webhooks:` section. Each webhook becomes an event at `<p>/<s>/ev/<name>`, with broker `webhook`, so a step publishes it the way it publishes any message:

```yaml
webhooks:
  notice-delivered:            # kebab-case: it becomes notify/sms/ev/notice-delivered
    post:
      requestBody: { content: { application/json: { schema: { … } } } }
```

**gRPC.** `entry: grpc` takes `Service.Method`, or the package-qualified name. Streaming is read from the `stream` keyword.

**AsyncAPI.** Channel ids are kebab-case. The broker comes from the channel's `bindings` key or its server's `protocol` (see [Brokers](#brokers)). Operations with `action: send` or `action: receive` say which way the owning service uses the channel. Only local `$ref`s (`#/components/…`) are followed; a `$ref` to another file is an error.

## 5. Connecting things

| To draw… | Write | In |
|---|---|---|
| a service depending on something | `uses: [{ to, how }]` | `service.yaml` |
| a client app using a service | `uses: [{ to, how }]` | `clients/<c>/v<n>/client.yaml` |
| a step calling something | `calls: [{ to, sends, gets }]` | the feature's step |
| a step calling a gRPC method of another service | `calls: [{ to: <p>/<s>/<feature> }]`, the feature whose entry is that rpc | the feature's step |
| a step publishing a message | `calls: [{ to: ev/<channel> }]`, or the queue or topic that carries it | the feature's step |
| a feature consuming a message | `entry: { message: <p>/<s>/ev/<channel> }` | the feature |
| a queue or topic carrying a channel | `events: [<p>/<s>/ev/<channel>]` | the resource |
| an SQS queue subscribed to an SNS topic | the topic's channel in `events:` of both | both resources |
| failed messages going to a queue | `outcome: { dead-letter: res/<queue> }` | the feature |
| a webhook sender | `entry: { webhook: { from: <name or address> } }` | the feature |
| a function used by a step | `calls: [{ to: fn/<id> }]` or `lib/<l>/<fn>` | the feature's step |

A call to a feature, rather than its service, makes the line land on that exact feature. Use it when you know which operation is called. The details box then names the platform, the service and the endpoint, read from the contract. When a step names only the service, it takes the endpoint from the start of `sends:` and marks it **not checked**, because that is your own text.

### Inside a service: in-process calls

Code inside a service never calls an endpoint. It runs a feature or a function directly.

#### A feature's function: `entry: fn`

`fn` is optional. It names the function that runs the feature, so the endpoint is one way to reach it and code is another, like the service layer behind a controller in MVC:

```
endpoint ─► entry ─┐
                   ├─► findStudent() ─► feature ─► process
feature / function ┘
```

The feature's page is drawn the same way: the function sits next to the feature, and each feature or function that calls it has a box leading into it. With no endpoint there is no Entry box, and the parameters and returns hang off the function.

```yaml
# With an endpoint: the contract says what goes in and out
entry:
  http: getStudent
  fn: { name: findStudent }

# With no endpoint: there is no contract, so it is written here
entry:
  fn:
    name: findStudent
    input:  [{ name: id, type: StudentId }]
    output: [{ name: student, type: Student }]
    throws: [STUDENT_NOT_FOUND]        # optional
```

**The contract is the function's input.** The function belongs to the entry, so it takes and returns what the entry says. There is one place to change it, and nothing to keep in step:

| Entry | The function's input and output |
|---|---|
| an endpoint, with `fn` | the contract. `input`, `output` or `throws` under `fn` is an error |
| `fn` only | `input` and `output` under `fn` |
| `schedule`, with `fn` | no input: a clock sends nothing |

When the code reshapes the request, that is a step, not another input:

```yaml
processes:
  - id: build-query
    kind: transform
    label: Build query
    in: [request]             # the contract's input
    out: [StudentQuery]
```

When other code needs to pass something else, put the logic in a feature with only `fn` and call it from the one with the endpoint.

A step calls the feature by its address, as always. List the inputs it passes, and `check` compares them with the contract, or with the `input` of a feature that has only `fn`:

```yaml
calls:
  - to: student/student/find-student
    sends: [id]               # text, such as "StudentId", is allowed too, but not checked
    gets: Student
```

- Only features and functions of the same service call the function, so it takes no `visibility`. Another service calls the endpoint, even when both run in one app.
- A direct call says `runs`, takes no `effect:`, and its side effects are in the caller's.
- A feature with no endpoint takes no `contract:`, and another service can't reach it (error). Give it an endpoint, or move what both need to a library.
- An endpoint without `fn` still works, so older files need no change, and code of the same service can still call the feature. Its own page shows a warning with the lines to add; `check` and the other pages do not. An `archived` line gets none. `npm run new` writes an `fn` for you.
- Use a feature with only `fn` for a use case of its own, with its own page, summary and versions. Use a function (`fn/<id>`) for a piece of logic.

#### Features and functions calling each other

An endpoint (HTTP, gRPC, webhook, message or schedule) is only the way in from outside. Inside the service, features and functions call each other directly, never over the network:

```
feature a:  entry → fn/a → dependencies
feature b:  entry → fn/b → feature a | fn/a
```

```yaml
# functions/b.yaml: what feature b's entry runs
processes:
  - id: run-a
    kind: processing
    label: Run a
    in: [Request]
    out: [Result]
    calls:
      - to: fn/a                  # the function
      # - to: <p>/<s>/a           # or the whole feature: its steps run, its endpoint is not called
```

- **To share logic, call the function.** Call the feature when you want everything it does, such as its validation.
- A call to a feature of the same service takes no `effect:`. Like a call to a function, its line says `runs`, and what its steps publish or change is in the caller's **Side effects**.
- `check` warns when a step calls its own service by the service's address, since that reads as a network call.
- What a function calls counts as the service's dependency, so it belongs in `uses` like a feature's calls.

A function of another service (`<p>/<s>/fn/<id>`) can't be called (error). Call an endpoint of that service, or move the function to a library.

## 6. Rules

### Enforced by `npm run check`

Errors stop the build. Warnings are listed but do not stop it.

**Files**
- A file in an unknown place is not loaded (error).
- A folder with files but no `platform.yaml`, `service.yaml` or `library.yaml` makes everything in it unloaded (error).
- `kind` must match the folder. `id` must match the file or folder name, be kebab-case, and not be a reserved word.
- Keys are strict: an unknown or misspelt key is an error. Old keys (`api:`, `trigger:`) get a hint saying what to write instead.
- `version` is semver.

**References**
- Every address must exist, and must be a kind that key can point at (see [the reference](#what-each-reference-may-point-at)).
- Clients may only use `facing: client` services.
- A service that is `facing: internal` may not be called, or listed under `uses`, by a service of another platform (error). Its events and its platform's resources are not affected.
- A service's functions, and its features with no endpoint, may only be called from that service (error). A `private` library function may not be called from a step (error).
- A library function must have a `visibility`; a service function and `entry.fn` may not (error).
- A platform library may only be used from its own platform. A service library or service resource may only be used by its own service and features.
- Step ids and group ids are unique within a feature, across both. Call ids are unique within a step.

**Process flow**
- `in` or `out` written as text, not a list of payload names (warning, in any line that is not archived). The last steps' `out` is the reply and may be text. Nothing after text can be followed, and the details box says "Data flow not checked".
- A `pattern:` has every role of its pattern and no other; its steps and calls exist; a part's name is used once; a facade hides, and a strategy, factory or template method has, at least two; variants that are steps of a group don't run one after the other (error).
- `next: to` must name a step of the feature, with a "did you mean" (error). Naming a group is an error: call it.
- `next: when`: an arm that is not `<condition> -> <step>` (error); `else` not last, or two `else` arms (error); `on:` that names no call of the step, with a "did you mean" (error); an arm written with `then` (warning: run `npm run tidy`).
- A `when:` on a link of a `next:` list (error: write a branch). A list that jumps to two or more steps at once (warning).
- A call to a group that contains a `response` step (error): a call comes back, a reply ends the request.
- A `calls: to` that names a group of the feature starts that group. Every step and group must be reachable from the first item, by order, a link or a call (error).
- Everything a step or group takes `in` must be available on every path to it (error).
- A name in a group's `in` that none of its steps takes in, nor a group they call, nor its own `out` (warning).
- A link's `pass` may only name what its sender has (error), and only what its receiver takes `in` (error).
- A group's `out` is a map. Each result must name a step of the group that puts it out, with a "did you mean" for a typo, or `in` for a name the group takes in (error).
- The step a group's result comes from must run on every path through the group: a branch that skips it leaves the caller without that result (error).
- An `out` that nothing after it takes in (warning). The last step's result is the reply, so it is fine.
- A group's `next:` may only be `end` (error).
- A step in a group that some step calls may not link out of the group: it returns to the caller (error).
- A call to a group with `async: true` and a `gets:` (error), or to a group that has an `out:` (warning): nothing comes back.
- `async:` or `parallel:` written on a step (error): `async` goes on a call, `parallel` on a group.
- A step of a parallel group with `next:` (error), or taking in what a sibling makes (error); a parallel group with one step, or with nothing to wait for (warning).
- `effect:` on a call to a group: it doesn't apply there (warning).
- A group called by more than one step (warning): its steps have no single number. Call it from one step, or export it as a function.
- No loops: a step or group may not lead back to itself, directly or through others (error). It is reported once, at the link that goes back, as `a → b → a`. Describe a retry in a step's `rules` or in `outcome:` instead.

**Entries and contracts**
- `entry` has exactly one of `http`, `grpc`, `message`, `schedule` and `webhook`, with or without `fn`, or `fn` alone (error). `input`, `output` or `throws` under `fn` next to one of them is an error: the contract says it. The operationId, rpc or channel must exist, and a mistyped name gets a "did you mean".
- A schedule has exactly one of `cron` or `every`. The cron and time zone must be valid.
- `sends:` written as a list on a direct call to a feature: each name must be one of its inputs, with a "did you mean" (error). A list on any other call is an error. A required input left out is not noticed.
- Contracts must parse and be valid OpenAPI, proto3 or AsyncAPI 3. AsyncAPI `$ref`s may not leave the file.
- Outbound webhook names are kebab-case and may not clash with a channel id.
- `outcome.ack: after <id>` must name a step or a group of the feature.

**Functions with a process**
- Only service functions may have `processes:` (error).
- A function's process gets the same flow checks as a feature's, starting from its parameters.
- Each `signature.output` type should be put out by one of its steps (warning).
- Functions, and features of the same service, may not call each other in a loop (error).
- A function with `final:` that changed since its fingerprint (warning, at `final:`).
- A `final` group that no longer matches the frozen function it was exported to (warning, at the group).
- `outcome.dead-letter` must be a queue or topic.
- `outcome.idempotency` must be a field of the payload.

**Warnings**
- An operation, rpc or received channel that no feature starts from.
- A queue or topic whose `broker` disagrees with its channel's binding. An SQS queue may list an SNS or EventBridge channel: it is subscribed to it.
- An `outcome:` on an entry that replies, or `overlap` on an entry that is not a schedule.
- A cycle of services that use each other.
- A feature or function that calls a resource, or another service (or its feature or event), that its service does not list under `uses`. Calls to libraries and to the service's own functions and features don't count.
- A step that calls its own service by the service's address: inside a service, name the function or feature.
- `effect:` on a call to a feature of the same service, which doesn't use it.
- A call to another service, its feature, or an `external` resource without `effect:`. Whether it changes anything there can't be told from the target, and without it Side effects leaves the call out. The hint says what `sends` looks like.
- A file in `layouts/` that is not a saved layout, or whose page no longer exists.
- A library with no functions. (A platform with no services is an error.)
- An `essential` function that nobody else may call: a service function, or a `private` library function.
- A library or service resource with the same id as one a level up: short references inside it now mean the nearer one.
- A bare id that fits more than one thing, for example `schools` once both the Schools Service and a `schools` database exist. It names every match and how to write each (`res/schools`, `school/schools`), and goes on reading it as the first.

### Conventions (not checked, but follow them)

1. **One feature per way in.** Each operation, rpc, consumed channel or schedule gets its own feature. What several of them share is a feature whose entry is only `fn`, or a function.
2. **Steps are verbs.** Labels read like "Check school" or "Publish payment-recorded". Write the `does:` line for someone who has never seen the code.
3. **Calls say what crosses the wire.** `sends:` is the query, request or message: write what is called first and its payload in braces (`GET /schools/{id} · { id: schoolId }`, `Ledger.PostEntry { paymentId, amount }`), because the details box shows them apart: what is called, then what it sends. `gets:` is the answer, including the failure cases (`School | 404`). Start database changes with the statement verb (`INSERT`, `UPDATE`, `DELETE`…) so Side effects counts them as create, update or delete.
4. **Say what a call to another service or outside system does there.** `effect: create`, `update` or `delete` when it changes something (it is then listed in Side effects), `effect: read` when it only looks, even over a POST, such as a token introspection. Elsewhere write `effect:` only to correct a wrong guess.
5. **`uses` matches the calls.** If a feature calls it, the service uses it. `check` warns when one is missing; it does not warn about a `uses` entry no feature calls, since a service may use something outside any feature (auth middleware, for example).
6. **One-way entries say how they finish.** Every `message`, `webhook` and `schedule` feature has an `outcome:` with at least `ack` (or `retry` for a schedule) and an `idempotency` key when deliveries can repeat.
7. **Group steps once a feature has more than about five**, into named phases such as "Check the request" or "Take the payment". Leave numbers out of group names; boxes are numbered for you, and a called group's steps are numbered under their caller (3.1, 3.2).
8. **Bump `version`** in every file you change (`npm run diff -- <base>` lists the files you missed): patch for wording, minor for new steps or calls. Edit the line's file in place for both; a process change never needs a new contract line. A breaking change that must run next to the old behaviour is a new major line: `npm run versions -- <feature> --major` (see [Versions](#7-versions-and-explicit-loading)).
9. **Declare at the lowest level that works.** Put a library or resource in the service if only that service uses it, and move it up a level once a second service needs it.
10. **Link steps to their code** in `code-map/`, never in the architecture files, once it is written or planned: name the function that does the step, not the file that calls it.
11. **A `name` reads like its id**: `school/roster` is the Roster Service. Two services with nearly the same name are told apart by nobody.
12. **Name the feature you call**, not only its service: `to: school/schools/by-id`. Then Called by is right for each of them.
13. **Contracts first.** Change the request, response or payload in the contract, not in the feature. The diagram follows.

## 7. Versions and explicit loading

Features, resources, libraries, clients and contracts are kept as **major lines**, one folder each. Minor and patch changes edit a line in place, so the pull request shows a diff. A new folder is only for a breaking change that has to be served next to the old one while callers move.

**The contract's version changes only when callers see a change.** A new process behind the same operation is not a new contract line: other teams read contract lines, and a new one with nothing new in it sends them looking for a change that isn't there.

| What changed | What to do | Contract |
|---|---|---|
| wording, notes | edit the line in place, patch bump | unchanged |
| the process: steps, calls, groups (callers send and get the same) | edit the line in place with a minor bump; or, to have it reviewed before it ships, a draft line (`--major`) that replaces the old one with `--replace` when it ships | **unchanged** |
| something callers see, served next to the old one while they move | a new contract line (`--contract`), then a new feature line on it (`--major`, `contract: v<n+1>`) | new line |

```
services/student/
  service.yaml                # features: { register: v2, find: v1, filter: v1 }   ← the line each one loads
  contracts/
    v1/api.openapi.yaml       # info.version: 1.4.0 — registerStudent has deprecated: true
    v2/api.openapi.yaml       # info.version: 2.0.0
  features/register/
    v1/feature.yaml           # version: 1.1.1   status: deprecated   sunset: 2027-06-30   contract: v1
    v2/feature.yaml           # version: 2.0.0   status: live                             contract: v2
```

**Explicit loading: the parent names the default line.** Each parent file lists every child it loads, with the line:

| Parent | Keys | Lists |
|---|---|---|
| `registry.yaml` (root of `architecture/`, `kind: registry`) | `clients`, `libraries` | every client, and every global library |
| `platforms/<p>/platform.yaml` | `resources`, `libraries` | the platform's resources and libraries |
| `platforms/<p>/services/<s>/service.yaml` | `features`, `resources`, `libraries` | the service's features, and its own resources and libraries |

```yaml
features:
  register: v2      # the bare address student/student/register is v2
  find: v1
```

Contracts are not listed: each feature names its contract line with `contract: v<n>`. A folder the parent does not list is **not loaded**, and `check` says what line to add. So a new file never changes what an existing reference means on its own; the parent's diff shows it (see also the short-reference warning in [Addresses](#2-addresses)).

**Status.** Every line has `status:`, one of `draft` (not served yet), `live` (served), `deprecated` (served, callers should move; may have `sunset: YYYY-MM-DD`) and `archived` (not served, kept as a record and left out of its parent's diagram). The default is not a status: the parent's map names it, and the pages and the brief call that line *default*. The folder `v<n>/` must hold a `version:` whose major is `n`; `v0/` is a design that has not been released.

**Addresses.** The default line has the bare address (`student/student/register`, `school/res/roster-db`, `lib/shared/validate-uuid`). Any line can be named with `@v<n>`: `student/student/register@v1`, `school/res/roster-db@v1`, `client/web@v1`. A library function carries the line on its library: `lib/shared@v1/validate-uuid`. A reference pinned that way keeps reaching that line when the parent names another. Events follow their contract: `ev/x` is the newest line that declares it, `ev/x@v1` an older one.

**Contract lines.** A feature names its line with `contract: v<n>`; it may leave it out only when the service has one line. A contract line has no status of its own: it is in use while a feature line that is not archived uses it. The feature's major and the contract's major are separate, so v2 of a contract can carry features still at v1.

**What `check` enforces** (group *Versions*, and *Missing files* for entries with no folder):
- every feature, resource, library and client folder is listed in its parent; one that is not is not loaded (error, with the line to add), and a reference to it says so
- a map entry names a line that exists (error, listing the lines), and a child that has a folder (error, with the create command)
- the default is not `draft` or `archived` (error); a `deprecated` default warns and names a live line to load instead
- `status: current` written in a file is an error that points at the parent's map
- the folder matches the major of `version:`
- an existing `contract:` line, with a suggestion when it is wrong
- no two served lines (not `draft`, not `archived`) on the same operation, rpc or channel of the same contract line
- a `deprecated` line and its contract agree: the operation, rpc or channel carries `deprecated: true`, and nothing else does (warning)
- `sunset` only on a deprecated line, and a warning once it has passed
- a call or declared `uses` to a deprecated line warns; to an archived line is an error
- a contract line used only by archived lines (warning)
- a file left in the old flat layout is an error that names its new place

**Commands.** Each works for a feature, resource (`<p>/res/<r>`), library (`lib/<l>`, `<p>/lib/<l>`) or client (`client/<c>`).

| Command | What it does |
|---|---|
| `npm run new -- <kind> <address>` | writes `<id>/v0/<kind>.yaml` with `status: live` and adds `<id>: v0` to its parent's map, in one run |
| `npm run versions -- <address> --major` | copies the default line, sub-folders too, to `v<n+1>/` with `version: <n+1>.0.0` and `status: draft`; the map is not changed |
| `npm run versions -- <address>@v<n> --default` | rewrites the parent's map entry to `v<n>`. The line must not be `draft` or `archived`. References that name it without `@v<n>` would move, so the command lists them (calls and declared `uses`) and stops: add `--yes` to let them move, or `--pin` to add `@v<old>` to each |
| `npm run versions -- <feature>@v<n> --replace` | only the process changed: the line must start from the same entry and contract line as the default one. Sets it `live`, names it in the parent's map and archives the old default line (dropping its `sunset`), in one step; contracts are not touched. References pinned to the old line (`@v<old>`) are listed first; `--yes` takes `@v<old>` off each so they reach the new line. A line with another entry is refused: serve the two side by side with `--default` |
| `npm run versions -- <address>@v<n> --status <status>` | sets one line's status: `draft`, `live`, `deprecated` or `archived`. The default line cannot be made `draft` or `archived` |
| `npm run versions -- <address> --release` | the design in `v0/` is ready: moves it to `v1/` with `version: 1.0.0`, names `v1` in the parent's map, turns `@v0` in calls, `uses` and code links into `@v1`, and makes a draft `live`. Refused when there is a `v1/` already, or, with `--repo <checkout>`, while a code link isn't built |
| `npm run versions -- <service> --contract --release` | the same for `contracts/v0/`: moves it to `v1/`, sets `info.version: 1.0.0` (or the proto `package … .v1`) and `contract: v1` in the features that named `v0` |
| `npm run versions -- <service> --contract` | copies the newest contract line to `v<n+1>/` and bumps `info.version` (or the proto `package … .v<n>`) |
| `npm run migrate-versions` | moves flat files into version folders, turns `status: current` into `live`, and writes every parent map and `registry.yaml`, once |

**Making a new line, step by step.** Run the copy command and commit the copy unchanged. Then make the change in a second commit, so the pull request shows it as a diff against the old line, not as a new file. For a copy that changes only the process, leave its `contract:` as it is; while it is a draft it may share the old line's operation, and `--replace` swaps it in when it ships. For a feature served next to the old one, give the copy its own contract line (`--contract`, then `contract: v<n+1>`), or `check` reports two lines on one operation once the copy is live. Then set its status to `live`, make it the default (`--default`), set the old one `deprecated` with a `sunset`, and mark the old operation `deprecated: true` in its contract. `--default` lists every reference that would move; decide for each whether it moves (`--yes`) or stays on the old line (`--pin`), so the pull request shows that decision.

**Reading versions.** A service page lists each feature once, for its default line, with a tag such as `v2 · 2 versions`; the feature page lists every line under *Versions*, as a switcher. Every details box of a versioned entity names the line, where its default is named (*Default named in*), and the other lines. `npm run context -- <feature>[@v<n>]` names the same, with the number of features that call each line by name, and adds two gaps: a `live` line with no sunset, and a `deprecated` line that callers still name.

## Reference

<!-- generated:start (npm run docs) -->
### Keys of each file

Every file starts with `apiVersion: registry/v1`, its `kind`, `id`, `version` and `name`. Keys are strict: a key not listed here is an error.

#### platform

File: `platforms/<platform>/platform.yaml`

| Key | Required | Type | Allowed | Description |
|---|---|---|---|---|
| `apiVersion` | yes | literal | `registry/v1` | Always registry/v1 |
| `id` | yes | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | kebab-case; must match the file or folder name |
| `version` | yes | string | matches `^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$` | Semantic version of this file; bump it when the file changes |
| `name` | yes | string |  | Display name shown on boxes and cards |
| `kind` | yes | literal | `platform` | Always platform |
| `code` |  | string |  | Catalogue code, e.g. PLT-SCH-002 |
| `owner` | yes | string |  | Team that owns it |
| `repo` |  | string |  | Where the code lives, as host/owner/name[/folder]: the paths in code-map/ start there. Text such as Owned elsewhere is fine when there is no repo to link to |
| `description` | yes | string |  | What the platform is for, in a sentence or two |
| `resources` |  | object |  | Every platform resource it loads, each with the line its bare address names, e.g. { register: v2 }. A folder not listed here is not loaded |
| `libraries` |  | object |  | Every platform library it loads, each with the line its bare address names, e.g. { register: v2 }. A folder not listed here is not loaded |

#### service

File: `platforms/<platform>/services/<service>/service.yaml`

| Key | Required | Type | Allowed | Description |
|---|---|---|---|---|
| `apiVersion` | yes | literal | `registry/v1` | Always registry/v1 |
| `id` | yes | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | kebab-case; must match the file or folder name |
| `version` | yes | string | matches `^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$` | Semantic version of this file; bump it when the file changes |
| `name` | yes | string |  | Display name shown on boxes and cards |
| `kind` | yes | literal | `service` | Always service |
| `code` |  | string |  | Catalogue code, e.g. SVC-SCH-STU |
| `facing` | yes | one of | `internal`, `platforms`, `client` | Who may call its endpoints. internal: services of its own platform; platforms: services of other platforms too; client: client apps too |
| `owner` | yes | string |  | Team that owns it |
| `runtime` | yes | string |  | Language, framework or platform it runs on |
| `style` |  | one of | `mvc`, `ports-and-adapters` | How its code is arranged. Its layers are linked in code-map/ as <service>#<layer> |
| `repo` |  | string |  | Where the code lives, as host/owner/name[/folder]: the paths in code-map/ start there. Text such as Owned elsewhere is fine when there is no repo to link to |
| `provides` |  | string |  | What other platforms get from it; labels lines on the home page |
| `description` | yes | string |  | What the service does |
| `uses` |  | object[] |  | Everything it depends on: resources, services, events, functions |
| `uses[].to` | yes | string |  | Address of another entity, e.g. school/res/roster-db, lib/shared/validate-uuid or a bare id in the same platform |
| `uses[].how` |  | string |  | What it is used for; shown on the line |
| `features` |  | object |  | Every feature it loads, each with the line its bare address names, e.g. { register: v2 }. A folder not listed here is not loaded |
| `resources` |  | object |  | Every service resource it loads, each with the line its bare address names, e.g. { register: v2 }. A folder not listed here is not loaded |
| `libraries` |  | object |  | Every service library it loads, each with the line its bare address names, e.g. { register: v2 }. A folder not listed here is not loaded |

#### feature

File: `platforms/<platform>/services/<service>/features/<feature>.yaml`

| Key | Required | Type | Allowed | Description |
|---|---|---|---|---|
| `apiVersion` | yes | literal | `registry/v1` | Always registry/v1 |
| `id` | yes | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | kebab-case; must match the file or folder name |
| `version` | yes | string | matches `^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$` | Semantic version of this file; bump it when the file changes |
| `name` | yes | string |  | Display name shown on boxes and cards |
| `status` | yes | one of | `draft`, `live`, `deprecated`, `archived` | draft: not served yet · live: served · deprecated: served, callers should move · archived: no longer served, kept as a record. Which line is the default is said by the parent file, not here |
| `sunset` |  | string | matches `^\d{4}-\d{2}-\d{2}$` | Deprecated versions: the day it stops being served; check warns once it has passed |
| `kind` | yes | literal | `feature` | Always feature |
| `contract` |  | string | matches `^v(?:0\|[1-9]\d*)$` | The contract line the entry is in: contracts/<line>/. May be left out when the service has one line |
| `summary` | yes | string |  | What the feature does, in a sentence |
| `entry` | yes | object |  | How the feature is started: one of http, grpc, message, schedule, webhook, and optionally fn, the function code of the same service calls directly. fn alone is a feature with no endpoint |
| `entry.http` |  | string |  | operationId in the service's api.openapi.yaml |
| `entry.grpc` |  | string | matches `^(?:[A-Za-z_][\w]*\.)+[A-Za-z_]\w*$` | Service.Method of an rpc in a .proto file in the service folder |
| `entry.message` |  | string |  | Address of an AsyncAPI channel: <platform>/<service>/ev/<channel>, or ev/<channel> in this service |
| `entry.schedule` |  | object |  | Started by the clock: exactly one of cron or every |
| `entry.schedule.cron` |  | string |  | Five-field cron: minute hour day-of-month month day-of-week |
| `entry.schedule.every` |  | string | matches `^\d+(?:s\|m\|h\|d)$` | A fixed interval instead of cron: a number and s, m, h or d, e.g. 15m |
| `entry.schedule.timezone` |  | string |  | IANA time zone the cron is read in, e.g. Europe/London. Default UTC |
| `entry.webhook` |  | object |  | Another system pushes to one of our endpoints |
| `entry.webhook.operation` | yes | string |  | operationId of the receiving endpoint in the service's api.openapi.yaml |
| `entry.webhook.from` | yes | string |  | Who pushes it: a name, or the address of a service, resource or client |
| `entry.webhook.event` |  | string |  | The sender's event type, e.g. payment_intent.succeeded |
| `entry.webhook.signature` |  | string |  | How the request is proven to come from the sender, e.g. Stripe-Signature (HMAC-SHA256) |
| `entry.webhook.sender-retries` |  | string |  | What the sender does when we do not answer 2xx |
| `entry.fn` |  | object |  | The function that runs the feature, for code of its own service, which calls it directly instead of over the network. Optional next to an endpoint; on its own, the feature has no endpoint |
| `entry.fn.name` | yes | string | matches `^(?!\d)(?!.*\/.*#)\S*[^\s().,:;]$` | The function's name, as its language writes it |
| `entry.fn.input` |  | object[] |  | What the caller passes. Only without an endpoint: with one, the contract says it |
| `entry.fn.input[].name` | yes | string |  | Parameter or result name |
| `entry.fn.input[].type` | yes | string |  | Its type, as written in code |
| `entry.fn.input[].description` |  | string |  | A note shown next to it |
| `entry.fn.output` |  | object[] |  | What the caller gets back. Only without an endpoint |
| `entry.fn.output[]` |  | object | same keys as `entry.fn.input[]` | { name, type, description? } |
| `entry.fn.throws` |  | string[] |  | Error codes the caller can get. Only without an endpoint |
| `outcome` |  | object |  | How a one-way entry (message, webhook, schedule) is acknowledged, retried and dead-lettered |
| `outcome.ack` |  | string | matches `^(?:on-receive\|on-success\|after [a-z0-9]+(?:[-_][a-z0-9]+)*)$` | When the message is acknowledged: on-receive, on-success, or after <step-or-group-id> (after a group: once its last step is done) |
| `outcome.retry` |  | object |  | { attempts, backoff? }: how often a failed run is tried again, and how far apart (500ms, 30s, 15m, 2h, 1d) |
| `outcome.retry.attempts` | yes | integer | ≥ 0 | Tries after the first; 0 means never retried |
| `outcome.retry.backoff` |  | string | matches `^\d+(?:ms\|s\|m\|h\|d)$` | Wait between tries |
| `outcome.dead-letter` |  | string |  | A queue or topic resource that failed messages go to |
| `outcome.idempotency` |  | string |  | The payload field that makes a repeat delivery harmless |
| `outcome.overlap` |  | one of | `skip`, `queue`, `allow` | Schedules: what happens if the last run is still going |
| `processes` | yes | object[] | one of 2 shapes, listed below; at least 1 | Steps in order; a step or a named group of steps |
| `processes[]` |  | object |  | **A step**, with these keys: |
| `processes[].id` | yes | string | matches `^[a-z0-9]+(?:[-_][a-z0-9]+)*$` | Unique in the feature, across steps and groups; used in next: to, calls: to (a group), links (#process:<id>) and ack: after <id> |
| `processes[].kind` | yes | one of | `validation`, `transform`, `processing`, `integration`, `persistence`, `messaging`, `response` | Sets the step's colour and icon |
| `processes[].label` | yes | string |  | Short verb phrase, e.g. Check school |
| `processes[].does` |  | string |  | One sentence on what happens |
| `processes[].in` |  | string or string[] |  | What the step receives: a list of payload names such as [ValidRequest, School], checked against the flow. Text is not checked and gets a warning, except as the reply of a last step |
| `processes[].out` |  | string or string[] |  | What the step hands on: a list of payload names such as [ValidRequest, School], checked against the flow. Text is not checked and gets a warning, except as the reply of a last step |
| `processes[].next` |  | object | one of 3 shapes, listed below | Where the flow goes next: end; a jump, [{ to, pass? }]; or a branch, { on?, when: [- <condition> -> <step>, - else -> <step>] }. Left out, it goes to the item after this one. A response step ends the process by itself |
| `processes[].next` |  | object |  | **A branch, like Kotlin's when**, with these keys: |
| `processes[].next.on` |  | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | The id of a call of this step whose answer the arms match, e.g. on: lookup with arms 1 row -> …, 0 rows -> … |
| `processes[].next.when` | yes | object[] | one of 2 shapes, listed below; at least 1 | Arms tried top to bottom; the first that holds wins. The last may be else -> <step>; else is optional, and without it the item after this one runs |
| `processes[].rules` |  | string[] |  | Business rules the step enforces |
| `processes[].map` |  | object[] |  | Field mappings, from → to |
| `processes[].map[].from` | yes | string |  | Source field or expression |
| `processes[].map[].to` | yes | string |  | Target field |
| `processes[].calls` |  | object[] |  | Everything the step calls |
| `processes[].calls[].id` |  | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | Defaults to the last segment of `to` |
| `processes[].calls[].to` | yes | string |  | What is called: a resource, service, feature, function or event, or the id of a group of this process (it runs like a function, then the step goes on) |
| `processes[].calls[].sends` |  | string or string[] |  | What goes out: a query, request or message, in a line. On a direct call to a feature (same service, or through its fn), a list of the inputs it is given, such as [id, lastName], checked against its contract; text is not checked |
| `processes[].calls[].gets` |  | string |  | What comes back, including failures |
| `processes[].calls[].effect` |  | one of | `create`, `update`, `delete`, `publish`, `read` | What the call does where it lands: create, update, delete, publish or read. Every value but read is listed in the feature's Side effects. Required on a call to another service, its feature, or an external system; guessed elsewhere: publish to an event, queue or topic, and create, update or delete in a database or cache by the statement or method sends starts with; check asks for it when that says nothing. Not used on a call to a group (say async: true there instead) or to a feature of the same service, whose own steps say what changes. |
| `processes[].calls[].async` |  | boolean |  | Start the call and go on without waiting for it. On a call to a group of this process nothing comes back (no gets:, and the group has no out:). On any other call gets: may stay: it says what the target answers, which nobody waits for. Leave it out for the usual call, which is waited for. |
| `processes[].pattern` |  | object |  | How the code behind it is arranged. It never changes what happens |
| `processes[].pattern.use` | yes | one of | `adapter`, `facade`, `strategy`, `factory`, `template-method`, `decorator` | The pattern |
| `processes[].pattern.why` | yes | string |  | The reason it was chosen, so a reviewer can judge it |
| `processes[].pattern.roles` | yes | object |  | Who plays which role: a step of the group, a call of the step, or a part, which only the code has. A part gets a design name such as payment-gateway, never a class or file name; code-map/ links it as <step>/<part> |
| `processes[]` |  | object |  | **A named group of steps, drawn in one box**, with these keys: |
| `processes[].group` | yes | string |  | The title of the box these steps are drawn in |
| `processes[].id` |  | string | matches `^[a-z0-9]+(?:[-_][a-z0-9]+)*$` | Unique in the feature, across steps and groups; defaults to the title in kebab-case. Write it so renaming the title keeps links working |
| `processes[].description` |  | string |  | Shown on the box, under its title |
| `processes[].in` |  | string or string[] |  | What the group receives: a list of payload names such as [ValidRequest, School], checked against the flow. Text is not checked and gets a warning, except as the reply of a last step |
| `processes[].out` |  | object |  | What the group returns, and where each result comes from: { Name: <id of the step in this group that puts it out> }, or { Name: in } for one of the group's own in passed through unchanged |
| `processes[].next` |  | literal | `end` | Only `end`: the process stops after this group. Links onward are written on the step inside it that hands on |
| `processes[].final` |  | boolean |  | Settled: not to be changed for a while. A final group can be exported to a function of the service with npm run export |
| `processes[].parallel` |  | boolean |  | Its steps run side by side, each with the group's in, and the group is done when all have finished. Its steps have no next:, and none takes in what a sibling makes. Only a group can say this |
| `processes[].pattern` |  | object |  | How the code behind it is arranged. It never changes what happens |
| `processes[].pattern` |  | object | same keys as `processes[].pattern` | How the code behind it is arranged. It never changes what happens |
| `processes[].steps` | yes | object[] | at least 1 | The steps drawn in this box |
| `processes[].steps[]` |  | object | same keys as `processes[]` | A step |

#### function

File: `platforms/<platform>/services/<service>/functions/<fn>.yaml · <library folder>/functions/<fn>.yaml`

| Key | Required | Type | Allowed | Description |
|---|---|---|---|---|
| `apiVersion` | yes | literal | `registry/v1` | Always registry/v1 |
| `id` | yes | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | kebab-case; must match the file or folder name |
| `version` | yes | string | matches `^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$` | Semantic version of this file; bump it when the file changes |
| `name` | yes | string |  | Display name shown on boxes and cards |
| `kind` | yes | literal | `function` | Always function |
| `type` | yes | one of | `function`, `util`, `class` | What kind of code it is |
| `visibility` |  | one of | `public`, `private` | Library functions only, and required there. public: anyone who may use the library; private: the library's own code. A service's function is never written with one: only its own service may call it |
| `essential` |  | boolean |  | Everyone should know this one: drawn as a special node everywhere it is used |
| `module` |  | string |  | Import path, if not the library's module |
| `description` | yes | string |  | What it does and when to use it |
| `signature` |  | object |  | Inputs, outputs and errors, written here |
| `signature.input` | yes | object[] |  | Parameters |
| `signature.input[].name` | yes | string |  | Parameter or result name |
| `signature.input[].type` | yes | string |  | Its type, as written in code |
| `signature.input[].description` |  | string |  | A note shown next to it |
| `signature.output` | yes | object[] |  | Results |
| `signature.output[]` |  | object | same keys as `signature.input[]` | { name, type, description? } |
| `signature.throws` |  | string[] |  | Error codes it can throw |
| `contract` |  | string |  | <file>#<name>: a signature in a *.contract.yaml next to service.yaml or library.yaml, e.g. shared.contract.yaml#validateUuid |
| `processes` |  | object[] | one of 2 shapes, listed below; at least 1 | What it does, as steps: the same syntax as a feature's processes. Service functions only |
| `processes[]` |  | object |  | **A step**, with these keys: |
| `processes[].id` | yes | string | matches `^[a-z0-9]+(?:[-_][a-z0-9]+)*$` | Unique in the feature, across steps and groups; used in next: to, calls: to (a group), links (#process:<id>) and ack: after <id> |
| `processes[].kind` | yes | one of | `validation`, `transform`, `processing`, `integration`, `persistence`, `messaging`, `response` | Sets the step's colour and icon |
| `processes[].label` | yes | string |  | Short verb phrase, e.g. Check school |
| `processes[].does` |  | string |  | One sentence on what happens |
| `processes[].in` |  | string or string[] |  | What the step receives: a list of payload names such as [ValidRequest, School], checked against the flow. Text is not checked and gets a warning, except as the reply of a last step |
| `processes[].out` |  | string or string[] |  | What the step hands on: a list of payload names such as [ValidRequest, School], checked against the flow. Text is not checked and gets a warning, except as the reply of a last step |
| `processes[].next` |  | object | one of 3 shapes, listed below | Where the flow goes next: end; a jump, [{ to, pass? }]; or a branch, { on?, when: [- <condition> -> <step>, - else -> <step>] }. Left out, it goes to the item after this one. A response step ends the process by itself |
| `processes[].next` |  | object |  | **A branch, like Kotlin's when**, with these keys: |
| `processes[].next.on` |  | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | The id of a call of this step whose answer the arms match, e.g. on: lookup with arms 1 row -> …, 0 rows -> … |
| `processes[].next.when` | yes | object[] | one of 2 shapes, listed below; at least 1 | Arms tried top to bottom; the first that holds wins. The last may be else -> <step>; else is optional, and without it the item after this one runs |
| `processes[].rules` |  | string[] |  | Business rules the step enforces |
| `processes[].map` |  | object[] |  | Field mappings, from → to |
| `processes[].map[].from` | yes | string |  | Source field or expression |
| `processes[].map[].to` | yes | string |  | Target field |
| `processes[].calls` |  | object[] |  | Everything the step calls |
| `processes[].calls[].id` |  | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | Defaults to the last segment of `to` |
| `processes[].calls[].to` | yes | string |  | What is called: a resource, service, feature, function or event, or the id of a group of this process (it runs like a function, then the step goes on) |
| `processes[].calls[].sends` |  | string or string[] |  | What goes out: a query, request or message, in a line. On a direct call to a feature (same service, or through its fn), a list of the inputs it is given, such as [id, lastName], checked against its contract; text is not checked |
| `processes[].calls[].gets` |  | string |  | What comes back, including failures |
| `processes[].calls[].effect` |  | one of | `create`, `update`, `delete`, `publish`, `read` | What the call does where it lands: create, update, delete, publish or read. Every value but read is listed in the feature's Side effects. Required on a call to another service, its feature, or an external system; guessed elsewhere: publish to an event, queue or topic, and create, update or delete in a database or cache by the statement or method sends starts with; check asks for it when that says nothing. Not used on a call to a group (say async: true there instead) or to a feature of the same service, whose own steps say what changes. |
| `processes[].calls[].async` |  | boolean |  | Start the call and go on without waiting for it. On a call to a group of this process nothing comes back (no gets:, and the group has no out:). On any other call gets: may stay: it says what the target answers, which nobody waits for. Leave it out for the usual call, which is waited for. |
| `processes[].pattern` |  | object |  | How the code behind it is arranged. It never changes what happens |
| `processes[].pattern.use` | yes | one of | `adapter`, `facade`, `strategy`, `factory`, `template-method`, `decorator` | The pattern |
| `processes[].pattern.why` | yes | string |  | The reason it was chosen, so a reviewer can judge it |
| `processes[].pattern.roles` | yes | object |  | Who plays which role: a step of the group, a call of the step, or a part, which only the code has. A part gets a design name such as payment-gateway, never a class or file name; code-map/ links it as <step>/<part> |
| `processes[]` |  | object |  | **A named group of steps, drawn in one box**, with these keys: |
| `processes[].group` | yes | string |  | The title of the box these steps are drawn in |
| `processes[].id` |  | string | matches `^[a-z0-9]+(?:[-_][a-z0-9]+)*$` | Unique in the feature, across steps and groups; defaults to the title in kebab-case. Write it so renaming the title keeps links working |
| `processes[].description` |  | string |  | Shown on the box, under its title |
| `processes[].in` |  | string or string[] |  | What the group receives: a list of payload names such as [ValidRequest, School], checked against the flow. Text is not checked and gets a warning, except as the reply of a last step |
| `processes[].out` |  | object |  | What the group returns, and where each result comes from: { Name: <id of the step in this group that puts it out> }, or { Name: in } for one of the group's own in passed through unchanged |
| `processes[].next` |  | literal | `end` | Only `end`: the process stops after this group. Links onward are written on the step inside it that hands on |
| `processes[].final` |  | boolean |  | Settled: not to be changed for a while. A final group can be exported to a function of the service with npm run export |
| `processes[].parallel` |  | boolean |  | Its steps run side by side, each with the group's in, and the group is done when all have finished. Its steps have no next:, and none takes in what a sibling makes. Only a group can say this |
| `processes[].pattern` |  | object |  | How the code behind it is arranged. It never changes what happens |
| `processes[].pattern` |  | object | same keys as `processes[].pattern` | How the code behind it is arranged. It never changes what happens |
| `processes[].steps` | yes | object[] | at least 1 | The steps drawn in this box |
| `processes[].steps[]` |  | object | same keys as `processes[]` | A step |
| `final` |  | object |  | Settled: not to be changed for a while. Written by npm run export or npm run freeze |
| `final.since` | yes | string | matches `^\d{4}-\d{2}-\d{2}$` | When it was marked final |
| `final.fingerprint` | yes | string | matches `^[0-9a-f]{16}$` | Of its content when frozen; npm run check warns when the content no longer matches |

#### library

File: `libraries/<lib>/library.yaml · platforms/<platform>/libraries/<lib>/library.yaml · platforms/<platform>/services/<service>/libraries/<lib>/library.yaml`

| Key | Required | Type | Allowed | Description |
|---|---|---|---|---|
| `apiVersion` | yes | literal | `registry/v1` | Always registry/v1 |
| `id` | yes | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | kebab-case; must match the file or folder name |
| `version` | yes | string | matches `^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$` | Semantic version of this file; bump it when the file changes |
| `name` | yes | string |  | Display name shown on boxes and cards |
| `status` | yes | one of | `draft`, `live`, `deprecated`, `archived` | draft: not served yet · live: served · deprecated: served, callers should move · archived: no longer served, kept as a record. Which line is the default is said by the parent file, not here |
| `sunset` |  | string | matches `^\d{4}-\d{2}-\d{2}$` | Deprecated versions: the day it stops being served; check warns once it has passed |
| `kind` | yes | literal | `library` | Always library |
| `module` | yes | string | matches `^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$` | Package name, e.g. @org/validation |
| `owner` | yes | string |  | Team that owns it |
| `repo` |  | string |  | Where the code lives, as host/owner/name[/folder]; the paths in code-map/ of its functions start there. Defaults to its service's or platform's repo |
| `description` | yes | string |  | What the library is for |

#### resource

File: `platforms/<platform>/resources/<resource>.yaml · platforms/<platform>/services/<service>/resources/<resource>.yaml`

| Key | Required | Type | Allowed | Description |
|---|---|---|---|---|
| `apiVersion` | yes | literal | `registry/v1` | Always registry/v1 |
| `id` | yes | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | kebab-case; must match the file or folder name |
| `version` | yes | string | matches `^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$` | Semantic version of this file; bump it when the file changes |
| `name` | yes | string |  | Display name shown on boxes and cards |
| `status` | yes | one of | `draft`, `live`, `deprecated`, `archived` | draft: not served yet · live: served · deprecated: served, callers should move · archived: no longer served, kept as a record. Which line is the default is said by the parent file, not here |
| `sunset` |  | string | matches `^\d{4}-\d{2}-\d{2}$` | Deprecated versions: the day it stops being served; check warns once it has passed |
| `kind` | yes | literal | `resource` | Always resource |
| `type` | yes | one of | `database`, `queue`, `topic`, `cache`, `external` | What kind of resource; external is a system outside your platforms |
| `broker` |  | one of | `sqs`, `sns`, `kafka`, `rabbitmq`, `eventbridge`, `pubsub`, `nats`, `redis`, `websocket`, `mqtt`, `pulsar`, `azure-service-bus`, `webhook` | For queues and topics: what it runs on |
| `detail` |  | string |  | One line shown on the box, e.g. PostgreSQL 16 · table students |
| `owner` |  | string |  | Team or vendor that runs it |
| `url` |  | string |  | External resources: where it lives |
| `ref` |  | string |  | External resources: the platform or service it really is, if it is modelled here |
| `events` |  | string[] |  | For queues and topics: the AsyncAPI channels carried, as event addresses |

#### client

File: `clients/<client>.yaml`

| Key | Required | Type | Allowed | Description |
|---|---|---|---|---|
| `apiVersion` | yes | literal | `registry/v1` | Always registry/v1 |
| `id` | yes | string | matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` | kebab-case; must match the file or folder name |
| `version` | yes | string | matches `^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$` | Semantic version of this file; bump it when the file changes |
| `name` | yes | string |  | Display name shown on boxes and cards |
| `status` | yes | one of | `draft`, `live`, `deprecated`, `archived` | draft: not served yet · live: served · deprecated: served, callers should move · archived: no longer served, kept as a record. Which line is the default is said by the parent file, not here |
| `sunset` |  | string | matches `^\d{4}-\d{2}-\d{2}$` | Deprecated versions: the day it stops being served; check warns once it has passed |
| `kind` | yes | literal | `client` | Always client |
| `detail` |  | string |  | One line shown on the box, e.g. React SPA · registrar staff |
| `uses` | yes | object[] | at least 1 | Client-facing services it calls |
| `uses[].to` | yes | string |  | Address of another entity, e.g. school/res/roster-db, lib/shared/validate-uuid or a bare id in the same platform |
| `uses[].how` |  | string |  | What it is used for; shown on the line |

### Entry kinds

`entry:` holds exactly one of these.

| Key | Example | Description |
|---|---|---|
| `http` | `http: registerStudent` | operationId in the service's api.openapi.yaml |
| `grpc` | `grpc: SchoolLookup.GetSchool` | Service.Method of an rpc in a .proto file in the service folder |
| `message` | `message: student/student/ev/student-registered` | Address of an AsyncAPI channel: <platform>/<service>/ev/<channel>, or ev/<channel> in this service |
| `schedule` | `schedule: { cron: "0 2 * * *", timezone: UTC }` | Started by the clock: exactly one of cron or every |
| `webhook` | `webhook: { operation: stripeEvents, from: Stripe, event: payment_intent.succeeded }` | Another system pushes to one of our endpoints |
| `fn` | `fn: { name: findStudent, input: [{ name: id, type: string }], output: [{ name: student, type: Student }] }` | The function that runs the feature, for code of its own service, which calls it directly instead of over the network. Optional next to an endpoint; on its own, the feature has no endpoint |

### Patterns

`pattern:` on a step or a group. A role is a step of the group, a call of the step, or a part, which only the code has; a variant is a step on a group and a part on a step. The variants of a group may not run one after the other: a branch picks one, or the group is `parallel`. `host` is the code of the step or group itself.

| use | Problem | On | Roles | Guide for the code |
|---|---|---|---|---|
| `adapter` | The format and errors of another system spread through our code | step | `port` (part): the interface our code calls; `adapter` (part): the only code that knows the other system; `wraps` (call): the call of this step it hides | host uses or implements port; adapter uses or implements port; host does not depend on adapter |
| `facade` | A caller must know several parts to get one answer | step, group | `facade` (part): the one thing the step asks; `hides` (part, 2 or more): the parts behind it | host uses or implements facade; facade uses or implements hides; host does not depend on hides |
| `strategy` | The same job is done in one of several ways | step, group | `strategy` (part): what every way has in common; `variant` (variant, 2 or more): the ways | host uses or implements strategy; variant uses or implements strategy; host does not depend on variant |
| `factory` | The input decides which kind of thing is made | step | `creator` (part): the only code that picks and makes one; `product` (part): what every kind has in common; `variant` (variant, 2 or more): the kinds | host uses or implements creator; creator uses or implements variant; variant uses or implements product; host does not depend on variant |
| `template-method` | The order of work is fixed, and one or two steps in it differ (inheritance) | step, group | `skeleton` (part): the parent that fixes the order; `variant` (variant, 2 or more): the children that fill in the steps | variant uses or implements skeleton; skeleton does not depend on variant; host does not depend on variant |
| `decorator` | Caching, logging or retrying is mixed into the main work | step | `component` (part): the interface both sides share; `decorator` (part): adds the extra work around another one | host uses or implements component; decorator uses or implements component; host does not depend on decorator |

### Styles

`style:` of a service. Each layer is a folder, linked in `code-map/` as `<service>#<layer>`.

| style | When | Layers | Guide for the code |
|---|---|---|---|
| `mvc` | Little to decide: mostly reading and saving one's own data | `controller`: takes requests and answers them; `service`: does the work; `repository`: reads and writes the data | controller does not use repository; service does not use controller; repository does not use controller; repository does not use service |
| `ports-and-adapters` | The rules are the value, or several outside systems are involved | `domain`: the business rules; `application`: the use cases, and the ports they need; `adapters`: HTTP, databases, other systems and the wiring | domain does not use application; domain does not use adapters; application does not use adapters |

### Step kinds

`validation`, `transform`, `processing`, `integration`, `persistence`, `messaging`, `response`

### Call effects

Write `effect:` on a call only to list something the guess leaves out, or to correct it. Left out, it is guessed from the target, and only two things are counted in Side effects: an event, queue or topic is `publish`; a database or cache is `write` when `sends` starts with INSERT, UPDATE, UPSERT, DELETE, SET, PUT, MERGE, REPLACE, HSET, LPUSH or INCR (or the step is `persistence` with no `sends`), otherwise `read`. A service or a feature of another service is none: it is not counted in Side effects. A function with steps, or a feature of the same service, runs in-process, so what its steps do is counted. A call to a group of the process is never counted; the group's own calls are. On a call to a group, `publish` or `write` means nothing comes back: the group's `out` is not added to what the calling step has.

**Line labels.** The effect is also the word on a step's line to the card it uses, shown when the line is lit. The label names more than Side effects counts: the declared `effect:` if there is one; `receive` for the channel the feature is consumed from, or the queue carrying it; otherwise the guess above. Where the guess is none, a service or feature is `read` when `sends` is a lookup (starts with GET or HEAD, or a gRPC method such as `Ledger.ListBalances` whose name starts with Get, List, Find, Search, Lookup, Read, Fetch, Check, Verify, Validate, Describe, Count or Introspect), otherwise `call`; a function, or a feature of the same service, is `runs`. A step that reaches one card with two calls draws one line with both words, such as `read · write`.

| Effect | Meaning |
|---|---|
| `publish` | sends a message or event (counted in Side effects) |
| `write` | changes stored data (counted in Side effects) |
| `read` | only reads (left out of Side effects) |
| `call` | calls another service or feature (counted in Side effects only when written) |

### Outcome values

| Key | Values |
|---|---|
| `ack` | `on-receive`, `on-success`, `after <step-or-group-id>` |
| `retry.backoff` | a number and a unit: `500ms`, `30s`, `15m`, `2h`, `1d` |
| `overlap` | `skip`, `queue`, `allow` (schedules only) |
| `dead-letter` | a queue or topic resource |
| `idempotency` | a field of the entry's input |

### Brokers

A queue or topic's `broker:`. AsyncAPI channels get theirs from a binding key or their server's `protocol`.

| broker | Shown as | AsyncAPI binding or protocol |
|---|---|---|
| `sqs` | SQS | `sqs` |
| `sns` | SNS | `sns` |
| `kafka` | Kafka | `kafka`, `kafka-secure` |
| `rabbitmq` | RabbitMQ | `amqp`, `amqps`, `amqp1` |
| `eventbridge` | EventBridge | `eventbridge` |
| `pubsub` | Pub/Sub | `googlepubsub` |
| `nats` | NATS | `nats` |
| `redis` | Redis | `redis` |
| `websocket` | WebSocket | `ws`, `wss` |
| `mqtt` | MQTT | `mqtt`, `secure-mqtt`, `mqtt5` |
| `pulsar` | Pulsar | `pulsar` |
| `azure-service-bus` | Service Bus | `azure-service-bus` |
| `webhook` | Webhook | OpenAPI `webhooks:` |

### Addresses

Every reference is an address. The file it points at:

| Address | Kind | Expected file |
|---|---|---|
| `school` | platform | `architecture/platforms/school/platform.yaml` |
| `school/roster` | service | `architecture/platforms/school/services/roster/service.yaml` |
| `school/roster/enroll` | feature | `architecture/platforms/school/services/roster/features/enroll/v0/feature.yaml` |
| `school/roster/fn/map-enrollment` | function | `architecture/platforms/school/services/roster/functions/map-enrollment.yaml` |
| `school/roster/ev/roster-inbox` | event | `architecture/platforms/school/services/roster/contracts/v1/asyncapi.yaml` |
| `school/res/roster-db` | resource | `architecture/platforms/school/resources/roster-db/v0/resource.yaml` |
| `school/roster/res/cache` | resource | `architecture/platforms/school/services/roster/resources/cache/v0/resource.yaml` |
| `lib/shared` | library | `architecture/libraries/shared/v0/library.yaml` |
| `lib/shared/validate-uuid` | function | `architecture/libraries/shared/v0/functions/validate-uuid.yaml` |
| `school/lib/rules` | library | `architecture/platforms/school/libraries/rules/v0/library.yaml` |
| `school/lib/rules/check-age` | function | `architecture/platforms/school/libraries/rules/v0/functions/check-age.yaml` |
| `school/roster/lib/rules` | library | `architecture/platforms/school/services/roster/libraries/rules/v0/library.yaml` |
| `school/roster/lib/rules/check-age` | function | `architecture/platforms/school/services/roster/libraries/rules/v0/functions/check-age.yaml` |
| `client/web` | client | `architecture/clients/web/v0/client.yaml` |

Short forms, as read inside feature `school/roster/enroll` (tried in this order; the first that exists wins):

| Written | Tried |
|---|---|
| `roster-db` | `school/roster/res/roster-db` → `school/res/roster-db` → `school/roster/fn/roster-db` → `school/roster/ev/roster-db` → `school/roster-db` → `roster-db` |
| `fn/map-enrollment` | `school/roster/fn/map-enrollment` |
| `ev/roster-inbox` | `school/roster/ev/roster-inbox` |
| `res/roster-db` | `school/roster/res/roster-db` → `school/res/roster-db` |
| `schools` | `school/roster/res/schools` → `school/res/schools` → `school/roster/fn/schools` → `school/roster/ev/schools` → `school/schools` → `schools` |
| `lib/shared/validate-uuid` | `school/roster/lib/shared/validate-uuid` → `school/lib/shared/validate-uuid` → `lib/shared/validate-uuid` |

Reserved, so never an id: `fn`, `ev`, `res`, `lib`, `client`.

### What each reference may point at

| Key | Kinds |
|---|---|
| `processes[].calls[].to` | resource, service, function, feature, event |
| service `uses[].to` | resource, service, function, feature, event |
| client `uses[].to` | service |
| resource `ref` | service, platform |
| resource `events[]` | event |
<!-- generated:end -->

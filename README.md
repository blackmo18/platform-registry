# Platform Registry

Architecture as code. You describe platforms, services, features and functions in small YAML files, and the app draws them as diagrams you can click through:

**the landscape (all platforms) → one platform → one service → one feature (its process, step by step) → one function**

| Term | Meaning |
|---|---|
| Landscape | All the platforms together. It is a set of platforms, not a set of microservices. "Show:" on the home page picks some platforms and opens them up to their services |
| Platform | A product area owned by one team, made of one or more services |
| Service | A part of one platform with its own owner, features and contracts, whether it runs alone (a microservice) or shares an app |
| Entry point | A way to start one of its features: an **endpoint** (HTTP, gRPC, message, schedule, webhook) from outside, or an **entry function** that only its own code calls |
| Function | Either a service's own, called only inside it, or in a library, which is how services share code |

See [Terms](docs/architecture-dsl.md#terms) for the rest.

Every level has its own URL, and the part after `#` selects a node on it, so you can share a link that points at one step:

```
/platform/school/service/roster/feature/enroll#process:check-school
```

![Feature tree](docs/screenshots/feature.png)

## Quick start

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. While `npm run dev` runs, saving any file under `architecture/` redraws the open page within about a second. Only the files you changed are parsed again.

## Writing the architecture

**Read [docs/architecture-dsl.md](docs/architecture-dsl.md).** It covers how to declare platforms, services, features, functions, libraries, resources and clients, and how to connect them. It also lists the rules `check` enforces and the conventions to follow. Its reference tables of every key and allowed value are generated from the schemas.

For one change at a time (add a step, group steps, connect two services), follow [docs/write-design.md](docs/write-design.md). To turn a conversation, a Mermaid diagram or a document into YAML, follow [docs/from-conversation.md](docs/from-conversation.md). To design a service before building it, follow [docs/design-first.md](docs/design-first.md). For an example from first idea to code, read [docs/design-conversation.md](docs/design-conversation.md). To choose a design pattern or a service's style (MVC, ports and adapters), read [docs/patterns.md](docs/patterns.md), and [docs/pattern-conversation.md](docs/pattern-conversation.md) for an example built in Spring Boot.

In short, each entity has its own file, and its folder decides what it belongs to:

```
architecture/
  registry.yaml                         # lists clients and global libraries, with the line each loads
  platforms/<platform>/
    platform.yaml                       # lists its resources and libraries
    resources/<resource>/v<n>/resource.yaml   # database · queue · topic · cache · external
    services/<service>/
      service.yaml                      # lists its features, resources and libraries
      contracts/v<n>/                   # one folder per major contract line
        api.openapi.yaml                # HTTP operations, inbound and outbound webhooks
        <name>.proto                    # gRPC
        asyncapi.yaml                   # message channels (AsyncAPI 3)
      features/<feature>/v<n>/feature.yaml  # entry → steps → calls; one folder per major line
      functions/<fn>.yaml
  libraries/<library>/v<n>/{library.yaml, functions/<fn>.yaml}
  clients/<client>/v<n>/client.yaml
code-map/                               # apart from the design: <address>: path#symbol, where each step is written
examples/student-service/               # sample code and tests for two features, linked by code-map/
examples/library-catalog-spring-boot.zip  # a design and the Spring Boot app built from it (SNS, SQS); not loaded here
examples/library-loans/                 # the same with ports and adapters and four design patterns; not loaded here
```

Features, resources, libraries, clients and contracts keep one folder per major line, so an old and a new version can be served side by side; minor and patch changes edit a line in place. Loading is explicit: a parent file lists each child with the line it loads (`features: { register: v2 }`), and the bare address names that line. A folder its parent does not list is not loaded. Each line has a `status` (`draft`, `live`, `deprecated`, `archived`). `npm run new` writes the file and its parent's entry together.

A feature's `entry` has at most one endpoint (`http`, `grpc`, `message`, `schedule` or `webhook`) and at most one entry function (`fn`), and needs one of the two. The function is what code of the same service calls directly; `fn` alone is a feature with no endpoint. Its inputs and outputs, and those of its `fn`, come from the contract the entry names (`fn` alone writes them itself). Entries that send no reply get an Outcome box (ack, retries, dead letter, idempotency). Every feature gets an Emits box, worked out from its calls.

The samples cover each kind:

| Platform | Shows |
|---|---|
| Student, School Directory, Identity | HTTP features, step groups, essential functions, cross-platform calls |
| Fees | an inbound payment webhook, an internal gRPC ledger (one rpc streams), Kafka events, a nightly schedule |
| Notifications | SQS queues with a dead-letter queue, an EventBridge bus fanning out to email and SMS workers, a delivery-receipt webhook, an outbound webhook to partners |

### Commands

| Command | What it does |
|---|---|
| `npm run new -- feature school/roster/enroll` | Creates a file from a template in the right folder. Works for every kind. |
| `npm run new -- feature school/roster/enroll --entry http:post` | Creates a feature together with its contract. See [Create a feature with its contract](docs/architecture-dsl.md#create-a-feature-with-its-contract). |
| `npm run check` | Validates every file and reference and prints `file:line:col` problems. Exits 1 on errors, and runs before every build. |
| `npm run context -- student/student/register` | Prints one feature as a brief: entry, steps, side effects, callers, **what to check** and **gaps to resolve**. Add `--json` for tools. See [Using the registry as context](docs/using-as-context.md). |
| `npm run context` | With no address, or a platform or service: who talks to whom, without opening a codebase. |
| `npm run code -- where student/student/find#query-students` | From a step to its file and function; `find` goes from a stack trace, file or error code to the step. See [Finding the code of a step](docs/using-as-context.md#finding-the-code-of-a-step). To set it up for a service: [Code mapping](docs/code-mapping.md). |
| `npm run versions -- student/student/register --major` | Starts the next major line of a feature as a draft copy. `--status <s>` on `…@v<n>` changes a line's status (making one current first lists the calls that would move; `--yes` or `--pin` decides); `--contract` on a service starts its next contract line. See [Versions](docs/architecture-dsl.md#7-versions). |
| `npm run versions -- school/roster/enroll --release` | Turns a finished `v0` line into `v1` at 1.0.0: folder, version, parent's entry, references and code links. |
| `npm run diff -- origin/main` | What this branch changes in the design, as Markdown for a pull request: side effects, steps, gaps, affected callers and files whose `version` was not bumped. |
| `npm run schema` | Regenerates `schema/*.schema.json` from the Zod schemas. With the VS Code YAML extension, these give autocomplete and inline errors. |
| `npm run docs` | Regenerates the reference section of `docs/architecture-dsl.md` from the same schemas. A unit test fails if you forget. |

### What `check` catches

Every file passes four gates before it is loaded:

1. It parses as YAML.
2. Its `kind` matches its folder.
3. It matches that kind's strict schema, where unknown or misspelt keys are errors.
4. Its `id` matches its file name.

Then every reference is resolved. A reference to a file that does not exist is always an error, and the message names the expected path, a "did you mean" and the command that creates it:

```
architecture/platforms/school/services/roster/features/enroll/v1/feature.yaml:39:9 error: Step "save-enrollment" calls "roster-dbb" → school/res/roster-dbb not found (expected platforms/school/resources/roster-dbb/v0/resource.yaml).
    Did you mean "school/res/roster-db"? Create it: npm run new -- resource school/res/roster-dbb
```

`check` also reports:
- operationIds that are not in the contract
- duplicate step or call ids
- calls to another service's functions, or to an `internal` service of another platform
- invalid OpenAPI, `.proto` or AsyncAPI contracts, and references outside the contract file
- an `entry` with no protocol or two, an unknown operationId or rpc (with "did you mean"), a missing channel, a bad cron or time zone
- operations, rpcs and received channels that no feature starts from
- a queue or topic whose broker disagrees with its channel's binding
- folders missing their `service.yaml`
- files in unknown places
- cycles and unused operations, as warnings
- a feature calling a resource or service that its service does not list under `uses`, as a warning

In the app, a broken reference is drawn as a red dashed "Missing" box, and the Problems drawer lists every problem.

## How it is built

```
src/core     plain TypeScript, no React or Next: addresses, model loading and validation,
             contract adapters, graph builders per view, layouts (ELK for lanes, dagre, feature tree)
src/server   the cached entry point the pages read ('use cache', tag "architecture")
src/app      thin Next.js routes, one per level, plus the dev reload action and watcher
src/ui       React: Explorer page shell, Canvas (React Flow), details box, side panel,
             search (⌘K), problems drawer
```

- **Layers are enforced by lint.** `src/core` cannot import React, Next or the UI, so the CLI and tests use the same code the app does.
- **Caching.**
  - Pages are prerendered from the YAML at build time and cached with `cacheLife('max')`.
  - In dev, a file watcher calls a server action that expires the `architecture` tag.
  - The loader keeps every parsed file keyed by its mtime, and memoizes linking.
  - In production, a model with errors is never served half-loaded: the last good model is kept, with a banner.
- **Rendering.**
  - Selection lives in the URL hash and is changed with `history.replaceState`, so selecting a node causes no navigation.
  - Each node and edge subscribes to its own highlight state in a small zustand store, so a click re-renders only the nodes and edges whose state changes.
  - The React Compiler handles memoization.
- **Extending.**
  - A new node kind is one entry in `src/core/kinds.ts` plus an icon.
  - A new view is a builder in `src/core/graph/views/` plus a route.
  - A new contract format is an adapter in `src/core/contracts/`.

## Saving a diagram layout

Drag boxes to arrange a page: your moves, and the cards you open or fold, are kept in this browser as a draft (the layout panel under the details box says "Draft"; hover it for details). Under `npm run dev`, press **Save** to write `layouts/<page>.json`, then commit that file to share the layout. **Discard** drops the draft; **Re-arrange** goes back to the automatic layout but keeps what is open, and saving after it removes the file when nothing is opened or folded. New or removed boxes never break a saved layout: the rest stays pinned and new boxes are placed automatically, below any box they would cover. A lane grows to hold a new box, and moves what is below it or to its right by as much.

## Tests

```bash
npm test
```

Vitest tests addresses, the per-file loader cache, every validation error with its file and line, and every view's node ids.

```bash
npm run e2e
```

Playwright builds the app and checks:
- deep links and hashes, including the old `#process_1_lookup` form
- that clicking selects without navigating
- search, copy link, Re-arrange and folding
- the essential-function style
- the not-found page

Before running the browser tests, install their browser once with `npx playwright install chromium`, unless one is already installed.

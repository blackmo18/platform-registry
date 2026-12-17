# Platform Registry

Architecture as code. You describe platforms, services, features and functions in small YAML files, and the app draws them as diagrams you can click through:

**all platforms → one platform → one service → one feature (its process, step by step) → one function**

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

Each entity has its own file, and its folder decides what it belongs to:

```
architecture/
  platforms/school/
    platform.yaml                       # kind: platform
    resources/roster-db.yaml            # database | queue | cache | external
    services/roster/
      service.yaml                      # kind: service
      api.openapi.yaml                  # the API contract (OpenAPI 3.1), edited on its own
      features/enroll.yaml              # the flow: steps and the calls each step makes
      functions/map-enrollment.yaml     # functions private to this service
      events/student-enrolled.schema.json
  libraries/shared/
    library.yaml
    functions/validate-uuid.yaml        # essential: true → special node everywhere
  clients/school-portal.yaml
```

Every file starts with the same header:

```yaml
apiVersion: registry/v1
kind: feature
id: enroll          # must match the file name
version: 1.2.0      # semver, versioned per file
name: Enroll student in school
```

A feature names an operation from the service's contract. Its inputs, outputs, method, path and errors come from the contract, so editing the contract updates the diagram without touching the feature file. Each step lists what it calls, and what it sends and gets back:

```yaml
api: enrollRoster
steps:
  - id: check-school
    kind: integration          # validation | transform | processing | integration | persistence | messaging | response
    label: Check school
    calls:
      - to: schools            # short form; full form: school/schools
        sends: "GET /schools/{id} · { id: schoolId }"
        gets: School | 404
```

References use one address scheme:

| Address | Meaning |
|---|---|
| `school` | platform |
| `school/roster` | service |
| `school/roster/enroll` | feature |
| `school/roster/fn/x` | function of a service |
| `school/res/roster-db` | resource |
| `lib/shared/validate-uuid` | library function |
| `client/web` | client app |

Inside a platform you can write just the id, such as `roster-db`, `fn/x` or `res/x`.

### Commands

| Command | What it does |
|---|---|
| `npm run new -- feature school/roster/enroll` | Creates a file from a template in the right folder. Works for every kind. |
| `npm run check` | Validates every file and reference and prints `file:line:col` problems. Exits 1 on errors, and runs before every build. |
| `npm run schema` | Regenerates `schema/*.schema.json` from the Zod schemas. With the VS Code YAML extension, these give autocomplete and inline errors. |

### What `check` catches

Every file passes four gates before it is loaded:

1. It parses as YAML.
2. Its `kind` matches its folder.
3. It matches that kind's strict schema, where unknown or misspelt keys are errors.
4. Its `id` matches its file name.

Then every reference is resolved. A reference to a file that does not exist is always an error, and the message names the expected path, a "did you mean" and the command that creates it:

```
architecture/platforms/school/services/roster/features/enroll.yaml:39:9 error: Step "save-enrollment" calls "roster-dbb" → school/res/roster-dbb not found (expected platforms/school/resources/roster-dbb.yaml).
    Did you mean "school/res/roster-db"? Create it: npm run new -- resource school/res/roster-dbb
```

`check` also reports:
- operationIds that are not in the contract
- duplicate step or call ids
- calls to another service's private functions
- invalid OpenAPI or event schemas
- folders missing their `service.yaml`
- files in unknown places
- cycles and unused operations, as warnings

In the app, a broken reference is drawn as a red dashed "Missing" box, and the Problems drawer lists every problem.

## How it is built

```
src/core     plain TypeScript, no React or Next: addresses, model loading and validation,
             contract adapters, graph builders per view, layouts (ELK, feature tree)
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

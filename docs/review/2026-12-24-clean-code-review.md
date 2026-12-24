# Clean code and design pattern review, 2026-12-24

Scope: `src/core` (domain), `src/server` and `src/app` (backend), `src/ui` (frontend), `scripts` (CLI). State reviewed: `b06db2b`. Sizes and complexity come from ESLint's `complexity`, `max-lines-per-function` (80, without blanks and comments) and `max-depth` rules, run once and not added to the config.

## Verdict

The architecture is clean; several functions inside it are not. Layers, plug-in points and data flow follow recognisable patterns and are kept. Single responsibility breaks down in a handful of very large functions, `link()` above all.

## 1. What is good, and should stay

| Pattern | Where |
|---|---|
| Layered, with a pure core | `src/core` has no React, Next or UI import, so the app, the CLI and the tests share it. No import cycle at runtime (type-only ones exist between `model` and `entry`). |
| Strategy and registry | `src/core/entry`: one `EntryKind` per protocol, listed in `ENTRY_KINDS`; views read the neutral `EntryPoint`. `scripts/scaffold/entries` does the same for `npm run new`. |
| Adapter | `src/core/contracts`: OpenAPI, AsyncAPI, proto and signatures behind one `ContractAdapter`. |
| Facade | `src/server/registry.ts` is the only server way in to the model; `layouts.ts` hides where layouts are stored. |
| Unit of work | `Workspace` in `scripts/scaffold`: changes are held back until `commit`, so a command that fails writes nothing. |
| Errors as data | Parsers and `link` return diagnostics with a line and a hint. |
| Thin frontend | Pages are plain view models (`PageView`) built on the server; each box subscribes to its own slice of the highlight store. |

## 2. Changed on this branch

| Change | Why |
|---|---|
| Lint layer rules use `**/ui/**`, `**/app/**`, `**/server/**`; `src/ui` may not import `src/app`. | The rules only matched `@/…` and one `../`. A file in `src/core/graph/views` importing `../../../ui/cx` passed lint. |
| `Explorer` and `DevReload` take server actions as `…Action` props. | `app` renders `ui` while `ui` imported `@/app/actions`: a circular dependency between layers. |
| `usePageLayout` (`src/ui/state/page-layout.ts`) taken out of `Explorer`. | One component held the draft, the saved file, saving, selection, folds and the page. |
| `useCopy` (`src/ui/state/copy.ts`) replaces two copies of the same code. | Duplication, and a bug: both said "Copied" when the browser refused or had no clipboard. |
| Whole-model rules moved from `link.ts` to `src/core/model/checks.ts`. | They were already separate functions. Moved as they were. |
| One `Loc` and one `Report`, in `src/core/model/types.ts`. | They were declared three times each under different names. |

## 3. Open, most valuable first

### 3.1 `link()` does everything (high)

`src/core/model/link.ts`: 760 lines in one function, complexity 234. It loads versions, creates entities, resolves references, links processes and runs checks, and its inner functions share about 20 local maps. No phase can be tested or read alone, and every new rule makes it longer.

Plan, one commit per step, with the tests green after each:
1. A `LinkContext` (entities, docs, files, `report`, `src`) instead of closures.
2. `versions.ts`: the "Versions and explicit loading" block. Its result is `docs`, `versionAlias`, `unlisted`.
3. `resolve.ts`: `resolve` and `explicitRef`.
4. `process.ts`: `linkProcess`, `numberSteps`, `linksOf`.
5. `entities.ts`: one builder per entity kind.
6. `link()` is then the list of phases in order.

### 3.2 Other functions with too many jobs (high to medium)

| Function | Lines | Complexity | Split by |
|---|---|---|---|
| `checkFlow` (`model/flow.ts`) | 277 | 106 | one function per check: ids, links, reach, data flow |
| `featureSpec` (`graph/views/feature.ts`) | 271 | 59 | entry, dependencies, targets, flow links, groups, steps |
| `featureBrief` (`context.ts`) | 161 | 109 | a list of rules, each `(feature, model) => { scenarios, gaps }` |
| `run` (`scripts/code/run.ts`) | 122 | 43 | a command table, as `ENTRIES` in the scaffolder |
| `layoutProcess` (`layout/tree.ts`) | 121 | 34 | columns, then rows, then lanes |
| `pageView` (`page.ts`) | under 80 | 33 | one builder per view, keyed by `Route["view"]` |

### 3.3 A function dressed up as a feature (medium)

`functionSpec` (`graph/views/function.ts`) builds a partial object, casts it `as unknown as Feature`, gives it `protocol: "http"`, and then edits the result to remove the endpoint it never had. `status`, `versions`, `errors` and `outcome` are missing, so a new read of one of them in `featureSpec` compiles and is undefined at runtime. Make `featureSpec` take the small interface both have (entry, steps, groups, flow, dataflow, emits).

### 3.4 Protocol knowledge outside its module (medium)

- Views pick entry rows by their display label: `k === "Auth"`, `"Streaming"`, `"Runs"` (`graph/info.ts`, `graph/views/feature.ts`) and `"Success"` (`context.ts`). Renaming a label silently drops it. Let `EntryPoint` say which rows are the summary.
- `entryVariant` (`graph/info.ts`) maps protocol to icon, and `link.ts` tests for `"message"` and `"schedule"`. These belong on `EntryKind`, so adding a protocol stays one module.

### 3.5 Casts instead of narrowing (medium)

`link.ts` had 38 lines casting to an entity or document type, `page.ts` 14. `page.ts` already has a checked `get(model, address, kind)`; move it to `core/model` and use it everywhere.

### 3.6 Smaller frontend duplication (low)

- The pills of a box and of a lane are written twice in `canvas/nodes.tsx`, and the async icon in `nodes.tsx` and `HowItWorks.tsx`.
- `HowItWorks` has its own localStorage store beside the `useUi` store, which already persists preferences. Moving it needs the old key read once.
- `Detail` is one long component; each section (rows, rules, mapping, table, code) can be its own.

### 3.7 Tooling (low)

- `eslint-plugin-boundaries` is installed and not used. Use it for the layers or remove it.
- `package-lock.json` and `pnpm-lock.yaml` are both committed; the docs use npm. Keep one.
- There is no CI. Lint, types, `check` and tests pass today, but only when someone runs them.
- After 3.1 and 3.2, add `complexity` and `max-lines-per-function` as warnings, so it stays that way.

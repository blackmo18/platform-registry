<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Terms

Use these words the same way in code, docs and screens (see "Terms" in `docs/architecture-dsl.md`). The **landscape** is a set of **platforms**; a platform is made of **services**. Never call the landscape, or a level of it, "microservices". An **entry point** is an **endpoint** (from outside the service) or an **entry function** (`entry.fn`, for its own service only). Services share in two ways: calling an endpoint, which `facing` (`internal`, `platforms`, `client`) allows, or a library. Another service's functions can't be called, so never write `visibility` on a service function or `entry.fn`; a library function needs `public` or `private`.

## Writing architecture files

Before writing or changing anything under `architecture/`, read `docs/architecture-dsl.md` and follow its rules and conventions. Run `npm run check` afterwards; it must report 0 errors and 0 warnings. Never write an Emits box or input and output fields into a feature: Emits is worked out from the calls, and fields come from the contract (only an entry that is just `fn`, which has no contract, writes its own `input` and `output`). A call waits unless it says `async: true` (start it and go on; from a group nothing comes back, from anything else `gets:` is only what it answers). `parallel: true` goes only on a group: its steps run side by side and the group waits for all; never use `effect:` on a group call to stop its `out` coming back. Step numbers are worked out (a called group's steps are 3.1, 3.2 under their caller): don't number labels or group names. A branch is `next: { on?: <call id>, when: [<condition> -> <step>, …, else -> <step>] }`: arms are tried top to bottom, `else` (last) is optional, and arms are written with `->` (run `npm run tidy` to rewrite `then`). A `response` step ends the request by itself, and a called group may not contain one.

After changing a schema in `src/core/model/schemas.ts` or an entry kind, run `npm run schema` and `npm run docs`.

## Landing page diagram: preferred layout and line style

The owner chose this for `/`. Do not change it unless they ask for it.

- Three equal-width horizontal architectural bands, top to bottom: Clients, Platforms (compact topological rows), Shared libraries.
- Lines are animated bezier curves with arrowheads (bottom → top across rows, side → side on the same row).
- Line labels are short on every page: a word (`calls`, `uses`, `reads`, `writes`, `publishes`, `consumes`, `owns`), or here the service's name. The full text is the line's `detail`, shown only in the details box.
- Line labels are hidden by default. "Show connection labels" in the details box turns them all on; a selected box still shows its own. A label slides along its line, or just beside it, to stay off boxes and other labels (`src/core/layout/labels.ts`); boxes and curves never move for it.
- Dragging a box updates the bezier curves automatically.
- Other pages keep their own layouts. Everything above is switched on by `routed: true` in `src/core/graph/views/home.ts` and, for the filtered page, `home-filtered.ts` only.
- The platform filter ("Show:" in the top bar, `/?platforms=fees,student&only=1`) keeps the bands and curves. A picked platform is a box around its services, and lines go from service to service (`calls`, `uses`, `consumes`, …). A platform they connect to is faded and shows only the services involved; `only=1` hides it. A service belongs to the platform whose folder it is in, never to a tag. With no filter the page is unchanged.

Code: `layoutRouted` in `src/core/layout/dagre.ts`, `src/core/layout/route.ts`, `src/core/layout/labels.ts`, `toEdges` in `src/ui/canvas/Canvas.tsx`. Tests in `tests/unit/views.test.ts` guard it.

## Feature and service pages: calls to other services

The owner chose this order: a call to another platform goes step → platform → service → feature; a call inside the platform goes step → service → feature. Platform and service cards start folded and take the lines of what is behind them. Opened, they show only what this page calls: never a service or feature it does not call, faded or not. A link to a card behind a folded one opens the way to it. The Dependencies list on the left has the same chain, mirrored (`dep:` ids), folded on its own. Code: `src/core/graph/views/providers.ts` (feature pages), `src/core/graph/views/used.ts` (service and platform pages), `placeColumn` in `src/core/layout/tree.ts`. Tests: `tests/unit/providers.test.ts`.

A platform page has one card per other platform whose services it uses, in "Provided by other platforms"; what is behind it is drawn past the lane, which grows to make room. Services that call in keep one card each (`service:` ids).

A service page does the same with everything the service calls: it goes to the platform's card, or to the service's inside the platform. The server lays the page out folded; `openChain` (`src/core/layout/chain.ts`) places what is behind an opened card in the browser. `uses` may name a service or a feature: both land in the same chain.

## Feature entries: one module per protocol

A feature starts from exactly one `entry`: `http` (OpenAPI), `grpc` (.proto), `message` (AsyncAPI 3 channel), `schedule` (cron or every) or `webhook` (an inbound OpenAPI operation with its sender). Optional next to it, `fn` (`name`) is the function that code of the same service calls directly. It takes and returns what the contract says, so never write `input` or `output` under it next to an endpoint: reshape the request in a step. On a direct call to a feature, list the inputs passed (`sends: [id, lastName]`), so `check` can compare them; `fn` alone is a feature with no endpoint. An endpoint without `fn` is allowed and warned about only on that feature's page (`noFunction` in `src/core/page.ts`), never by `check`. Each protocol is one module in `src/core/entry/`, listed in `src/core/entry/index.ts`. A module owns its schema, its lookup in the contract and its "unused" check, and returns a protocol-neutral `EntryPoint`. Views read only `EntryPoint`: never branch on the protocol in `src/core/graph` or `src/ui`. Event schemas live in the service's `contracts/v<n>/asyncapi.yaml`, not in `events/*.schema.json`.

## Versions and explicit loading

Features, resources, libraries and clients are folders of major lines (`features/<f>/v<n>/feature.yaml`, `resources/<r>/v<n>/resource.yaml`, `libraries/<l>/v<n>/`, `clients/<c>/v<n>/client.yaml`), and contracts are `contracts/v<n>/` in the service folder. Edit a line in place for a minor or patch change. A process-only change keeps the contract: edit in place, or draft a line (`--major`) and swap it in with `npm run versions -- <feature>@v<n> --replace`; never add a contract line callers would not notice. For a breaking change that must be served next to the old one, run `npm run versions -- <address> --major` (or `-- <service> --contract`), commit the copy unchanged, then make the change in a second commit.

Loading is explicit: the parent lists each child with the line it loads (`service.yaml`: `features`, `resources`, `libraries`; `platform.yaml`: `resources`, `libraries`; `architecture/registry.yaml`: `clients`, `libraries`). The bare address names that line; `@v<n>` pins another. Never write `status: current`: a line's status is `draft`, `live`, `deprecated` or `archived`. A finished `v0` line becomes `v1` with `npm run versions -- <address> --release` (`-- <service> --contract --release` for its contract). Create files with `npm run new`, which adds the parent's entry, and change the default with `npm run versions -- <address>@v<n> --default`. When `--default` lists references that would move, ask the person whether they move (`--yes`) or stay (`--pin`); never pick for them.

## Short references

A bare id (`schools`) is looked up in several places. When `check` warns that it could mean more than one thing, write the explicit form it suggests (`res/schools`, `ev/x`, `fn/x` or the full address). Write the explicit form from the start for a queue named after its channel. See "Versions" in `docs/architecture-dsl.md`. Never edit an `archived` line except to delete it.

## Saved layouts

A page's box positions have two layers, and neither ever changes `architecture/`.

- **Draft, in the browser.** Each drop (`onNodeDragStop`) pins every box on the page and keeps it in localStorage under `platform-registry-layout:<page key>` (`src/ui/state/layouts.ts`). Nothing is written during a drag; writes are debounced and idle. A box dropped on a sibling pushes it: both give way, inside their lane, before the page is pinned (`pushApart` in `src/core/layout/collide.ts`); boxes the drop does not reach stay put. Re-arrange makes a draft of the automatic layout (`auto`).
- **Saved file.** Save in the layout panel (`npm run dev` only) calls the `saveLayout` action, which writes `layouts/<page key>.json` (`src/server/layouts.ts`, `LAYOUTS_DIR` overrides the folder). The file is committed, so the team shares it. `RouteView` reads it with `readLayout` (cache tag `layouts`, apart from the page's own cache) and passes it to `Explorer`.

Both layers also keep `folds`: the cards opened or folded with their round button, only where that differs from how the page starts (`src/core/layout/folds.ts`). Opening or folding starts a draft like a drop does; a card opened only by a link is not kept until something else is. Re-arrange keeps the folds.

A page shows the draft, else the saved file, else the automatic layout. `applyPins` (`src/core/layout/pins.ts`) applies pins by node id: a pin whose node is gone or whose parent changed is dropped, unpinned boxes keep their automatic place, and a card behind an opened one stays beside it (one that would overlap a sibling, at the top level or in the same lane, moves below it), a lane grows to hold its boxes and pushes its siblings below or to its right by as much, and `seen` (every id the page had, all branches open) tells new boxes from folded ones. Keep `applyPins` pure and linear, and keep drag handling free of storage and state writes.

## Using a feature as context for code, tests and review

Before changing code behind a feature, writing its tests, or reviewing a change to it, run `npm run context -- <platform>/<service>/<feature>` and read the whole brief. Treat **What to check** as prompts for acceptance criteria and tests, not as a finished list, and raise every item under **Gaps to resolve in review** with the person instead of guessing. The brief is built from `src/core/context.ts`; see `docs/using-as-context.md`. To review a branch, start with `npm run -s diff -- <base>`: what it changes in the design, who it affects, and files whose `version` was not bumped.

## Short design requests

For a request such as "add a step", "group these", "create a service", "convert to a function" or "connect X to Y", follow `docs/write-design.md`: its rules on every request, then the recipe.

- Write only what was asked, plus what `check` needs for it. Reviewing the design is the architect's part: name a problem in one line, and still write what was asked unless a rule forbids it.
- No code is planned or written until the architect approves the design; `check` passing is not approval. Record a review as "Review and approve" in `docs/design-first.md` says.
- Never connect a service to another platform's database, though `check` allows it. Call the owning service.
- After an id changes or moves, correct every branch, call and `code-map/` line that names it.
- `check` does not notice a `TODO` or an example value left by `npm run new`: replace it or name it in your answer.

## Design patterns and styles

`pattern:` (step or group) and `style:` (service) say how code is arranged, never what happens. Follow `docs/patterns.md`.

- Write one only when the person asked for it or agreed to it. You may suggest one in a line of your answer.
- Anything that changes the flow (retry, queue, lock, order, parallel) is written as steps, calls and rules, not as a pattern.
- A part has a design name (`book-catalog`), never a class or file name; `code-map/` links it as `<step>/<part>`.
- They guide whoever builds the code. The registry never checks code against them: `code verify` only says whether linked files and symbols exist. Build, tests and architecture tools are each project's own choice.
- Variants that are steps of a group need a branch between them or `parallel: true`. Usually one step with the variants as parts is simpler.
- The catalogue of patterns and styles is `src/core/patterns.ts`. Schema, `check`, brief and the reference all read it: add a pattern there, then run `npm run schema` and `npm run docs`.

## From conversation, Mermaid or Markdown to YAML

When someone describes, sketches or pastes a system or process, follow `docs/from-conversation.md`. For something not built yet, go on with `docs/design-first.md`.

- Run `npm run -s context` first (add a platform or service address for more) and reuse what exists.
- Never invent an owner, a failure path, a field or a service. Ask, or list it as open.
- A feature that isn't built is `status: draft` (`npm run new … --draft`). The design changes first, then the code.

## Finding the code of a step

`code-map/` says where each step, group, feature or function is written, one `<address>: path#symbol` line each (any language, no line numbers). Never write file or function names into `architecture/`, except the name of a feature's `entry.fn`: `npm run new` writes one from the feature's id, and for a feature already built ask for the real one.

| You have | Do |
|---|---|
| a step | `grep -r "<feature>@v<n>#<step>" code-map/` |
| a stack trace or log | `npm run -s code -- find - < trace.txt` |
| an error code, a file, a symbol, words | `npm run -s code -- find <text>` |
| a step with no link, or nothing found | your own search, in that service's repo only |

`npm run -s code -- where <feature>#<step> --repo <checkout>` adds the current line, and falls back to the step's group or feature. Once an answer is confirmed, save it with `npm run -s code -- set <feature>#<step> <path#symbol>`; if unsure, ask instead. After renaming a step or feature, correct its address in `code-map/`: `check` warns about one that no longer exists. After moving code, run `npm run -s code -- verify <service> --repo <checkout>`. A feature's tests are linked as `<feature>@v<n>#tests`. To map a feature or connect a service's repo, follow `docs/code-mapping.md`.

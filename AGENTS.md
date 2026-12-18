<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Writing architecture files

Before writing or changing anything under `architecture/`, read `docs/architecture-dsl.md` and follow its rules and conventions. Run `npm run check` afterwards; it must report 0 errors and 0 warnings. Never write an Emits box or input and output fields into a feature: Emits is worked out from the calls, and fields come from the contract.

After changing a schema in `src/core/model/schemas.ts` or an entry kind, run `npm run schema` and `npm run docs`.

## Landing page diagram: preferred layout and line style

The owner chose this for `/`. Do not change it unless they ask for it.

- Rows, top to bottom: client apps, then each platform below whatever uses it, libraries on the bottom row.
- Lines are right angles with rounded corners. They leave the bottom of a box and enter the top of the other.
- Line labels are hidden by default. "Show connection labels" in the details box turns them all on; a selected box still shows its own.
- Dragging a box re-routes the lines in the same style. It must never fall back to curves.
- Other pages keep their own layouts. Everything above is switched on by `routed: true` in `src/core/graph/views/home.ts` only.

Code: `layoutRouted` in `src/core/layout/dagre.ts`, `src/core/layout/route.ts`, `toEdges` in `src/ui/canvas/Canvas.tsx`. Tests in `tests/unit/views.test.ts` guard it.

## Feature entries: one module per protocol

A feature starts from exactly one `entry`: `http` (OpenAPI), `grpc` (.proto), `message` (AsyncAPI 3 channel), `schedule` (cron or every) or `webhook` (an inbound OpenAPI operation with its sender). Each protocol is one module in `src/core/entry/`, listed in `src/core/entry/index.ts`. A module owns its schema, its lookup in the contract and its "unused" check, and returns a protocol-neutral `EntryPoint`. Views read only `EntryPoint`: never branch on the protocol in `src/core/graph` or `src/ui`. Event schemas live in the service's `asyncapi.yaml`, not in `events/*.schema.json`.

## Using a feature as context for code, tests and review

Before changing code behind a feature, writing its tests, or reviewing a change to it, run `npm run context -- <platform>/<service>/<feature>` and read the whole brief. Treat **What to check** as prompts for acceptance criteria and tests, not as a finished list, and raise every item under **Gaps to resolve in review** with the person instead of guessing. The brief is built from `src/core/context.ts`; see `docs/using-as-context.md`.

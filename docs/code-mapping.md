# Code mapping: set it up for a service

Links each step of a diagram to the file and function that does it, so a bug in a step leads to its code and a stack trace leads to its step. For a person or an AI agent to follow. The format is in [Source code](architecture-dsl.md#source-code-where-a-step-is-written), the lookups in [Finding the code of a step](using-as-context.md#finding-the-code-of-a-step).

Commands run in the registry's folder. `<checkout>` is the full path to the **root** of the service's repo on this machine.

## Before you start

1. The service and its features are in `architecture/`. If not, start with [from-conversation.md](from-conversation.md).
2. `service.yaml` says where the code is. Links start from this folder.

   | The code is in | Write |
   |---|---|
   | its own repo | `repo: github.com/acme/student` |
   | a folder of a monorepo | `repo: github.com/acme/platform/services/student` |
   | a folder on your machine only | `repo: my-pc.local/me/student` (any made-up name with a dot) |

3. There is a local checkout. Nothing is read over the network.

## Map one feature

Start with one feature that people often debug, not the whole service.

1. Read its steps, calls and rules:

   ```bash
   npm run -s context -- student/student/find
   ```

2. For each step, search the service's repo for the function that does the work. Start from what the brief names: the route or operationId, tables, queues, called services, error codes.
3. Open the function and compare it with the step: what it takes in, gives back and calls.
4. If it fits, save it. With `--repo`, a file or function that isn't there is refused:

   ```bash
   npm run -s code -- set student/student/find#query-students "src/find/repository.ts#StudentRepository.search" --repo <checkout>
   ```

5. If you aren't sure, **leave the step unlinked** and note why. A wrong link looks as true as a right one.
6. If the code does something else than the step says, don't link around it. Report the difference: either the code or the design is wrong.
7. Check the result. Look at every `unsure` line yourself:

   ```bash
   npm run -s code -- verify student/student --repo <checkout>
   ```

   ```bash
   npm run check
   ```

8. Report the steps linked, the steps left unlinked and why, the `unsure` ones, and any difference between code and design.

## What to link

| Case | Link |
|---|---|
| A step is one function | that function, not the handler that calls it |
| A step is spread over a few functions | each of them, up to three: `set <step> <a> <b>` |
| One function does several steps | the group, if they are in one; otherwise the same function on each step |
| The handler or entry point | the feature itself: `set student/student/find <path#symbol>`. With an `entry.fn`, that function (in MVC, the service method, not the controller's) |
| A step of a service function | `set student/student/fn/<id>#<step> <path#symbol>` |
| SQL, a template, a config file | the file, without `#` |
| A shared library function | the function's address: `lib/shared/validate-uuid`. Its library needs a `repo:` |
| A plain reply, or a step a framework does | nothing: `where` falls back to the group or feature |
| A part of a pattern, a layer of a style | see [Patterns and styles](#patterns-and-styles) |
| Not written yet, on a draft feature | the planned place, with `--planned` instead of `--repo` |

## Patterns and styles

A design with a `pattern:` or `style:` has two more kinds of address:

| Address | Link |
|---|---|
| `<feature>#<step>/<part>` | the interface or class that plays that role |
| `<service>#<layer>` | the layer's folder, without `#` |

```bash
npm run -s code -- set library/loans/borrow-book#check-book/book-catalog "src/main/java/com/example/loans/application/port/BookCatalog.java#BookCatalog" --repo <checkout>
```

- Link the step itself to the code that **uses** the pattern, not to the wiring that puts the parts together. The wiring may name every part; the step may not.
- Give each part its own file. In a shared file every name is there anyway, so `verify` can only say `unsure`.

`verify` then has a line per pattern and style: `holds`, `unsure`, `not built yet`, or `broken` with the file and the name that shouldn't be there. **`broken` counts on a draft too** when the code is there and wrong.

## What the file looks like

`code set` writes it. You may also edit it by hand; always name the version (`@v1`).

```yaml
# code-map/student/student.yaml
# a feature: its entry point
student/student/find@v1: src/find/handler.ts#findStudent
# a step
student/student/find@v1#query-students: src/find/repository.ts#StudentRepository.search
# a step in two places
student/student/find@v1#validate-query: [src/find/validate.ts#validateQuery, src/find/limits.ts]
# a group
student/student/register@v2#get-additional-data: src/register/additional.ts#additionalData
# a function of the service
student/student/fn/get-additional-data: src/register/additional.ts#additionalData
```

## Keep it right

| After | Do |
|---|---|
| moving or renaming code | `verify` names the broken links and where the code seems to be now; correct each with `set` |
| renaming a step, group or feature in the YAML | correct its address in `code-map/`; `npm run check` names the line |
| starting a new version with `npm run versions -- <feature> --major` | nothing: links are copied. Correct them as the new version's code is written |
| deleting a step or feature | delete its lines |

`verify` proves that the file and function exist, not that they do what the step says.

## Connect the service's repo

Code changes there, where nobody sees `code-map/`. Copy these two blocks into the service's repo.

### For its AGENTS.md or CLAUDE.md

Replace:
- `<registry>`: the path to a checkout of the registry, such as `../platform-registry`, with `npm ci` run in it once
- `<service>`: the service's address, such as `student/student`

````markdown
## Architecture registry

The design of this service is in the platform registry, at `<registry>`. Its address there is `<service>`, and a feature's is `<service>/<feature>`. Run these from this repo.

- **From a stack trace or log to the step:**
  `npm --prefix <registry> run -s code -- find - --repo "$(git rev-parse --show-toplevel)" < trace.txt`
- **From a step to its code:**
  `npm --prefix <registry> run -s code -- where <service>/<feature>#<step> --repo "$(git rev-parse --show-toplevel)"`
- **Before changing a feature**, read its brief: `npm --prefix <registry> run -s context -- <service>/<feature>`. If the change makes the design wrong, say so and propose the YAML change; don't let them differ quietly.
- **After moving, renaming or deleting code**, run
  `npm --prefix <registry> run -s code -- verify <service> --repo "$(git rev-parse --show-toplevel)"`
  and correct each broken link:
  `npm --prefix <registry> run -s code -- set <service>/<feature>#<step> "<path#symbol>" --repo "$(git rev-parse --show-toplevel)"`
  Paths start from the service's folder. The link is saved in the registry, so it needs its own commit there.
- **If a step has no link**, search this repo, then save the answer with `set`. If unsure, ask; never guess.
````

### For its CI (GitHub Actions)

Replace:
- `<owner>/<registry-repo>`: the registry on GitHub
- `<service>`: the service's address

Save it as `.github/workflows/architecture-links.yml`.

```yml
name: Architecture links
on: pull_request
permissions:
  contents: read
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          path: service
      - uses: actions/checkout@v4
        with:
          repository: <owner>/<registry-repo>
          path: registry
          # Only for a private registry: a token that can read that repo and nothing else.
          # token: ${{ secrets.REGISTRY_READ_TOKEN }}
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
        working-directory: registry
      - run: npm run -s code -- verify <service> --repo "$GITHUB_WORKSPACE/service"
        working-directory: registry
```

- It fails on a broken link. `unsure` links are listed but don't fail.
- When a pull request moves linked code, it fails until the registry has the new link. Merge the registry's change first or together with it, then run the job again.
- GitHub gives no secrets to pull requests from forks, so with a private registry the job fails there.

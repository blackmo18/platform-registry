# From a conversation to the diagram

How to turn what someone says, a Mermaid diagram or a Markdown document into this registry's YAML, and what each key looks like in the app. It is written for an AI assistant working with an architect, QE or engineer, and works the same by hand. The format itself is in [architecture-dsl.md](architecture-dsl.md).

For one small change (add a step, connect two services), use the recipes in [write-design.md](write-design.md) instead.

## Procedure

1. **Read what is there.** `npm run -s context` lists every platform, service and cross-platform dependency; add an address for one platform, service or feature. Reuse what exists before adding anything.
2. **Extract the facts** (table below) from the input. Say them back as a short list, marking each one *said*, *already in the registry* or *open*.
3. **Ask about what is open.** One round, only what changes the diagram. If the person doesn't know, leave it out of the YAML and list it in your answer. Never invent an owner, a failure path or a service.
4. **Create the files** with `npm run new` (add `--draft` for a feature that isn't built yet), so ids, folders, contracts and parent lists are right. Then fill them in.
5. **Check.** `npm run check` must say 0 errors and 0 warnings. Then `npm run -s context -- <feature>`: put each item under **Gaps to resolve in review** to the person.
6. **Show it.** Give the page's link, `/platform/<p>/service/<s>/feature/<f>`, with the open questions.

## What to extract

| Fact | Goes in | Ask when missing |
|---|---|---|
| Who owns it, what it runs on | `owner`, `runtime` in service.yaml | always |
| What starts it: a request, a message, a clock, someone's webhook | `entry`, one per feature | always |
| Which service or resource does each part | `calls: - to:` | when two could |
| What a call changes there | `effect: create · update · delete · read` | for another service or outside system |
| Does the caller wait | `async: true` when it doesn't | when "send", "notify" or "publish" is ambiguous |
| What happens when it fails | `rules`, `gets: X \| 404`, `next: when`, errors in the contract | for every call outside the service |
| Can it run twice | `outcome: idempotency` | for messages and webhooks |
| Fields and types | the contract, never the feature | when a request or event is new |

## Input to YAML

| Said or drawn | Write |
|---|---|
| "then", next line, `A --> B` | the next step in the list; no `next:` needed |
| "if … otherwise", `{decision}`, `-->\|label\|`, `alt` / `else` | `next: { when: [<condition> -> <step>, else -> <step>] }`; add `on: <call id>` when the answer of a call decides |
| "reject", "return an error" | a step of `kind: response`, and the status in the contract |
| "in the background", "without waiting", `-)` | `async: true` on the call |
| "at the same time", `par` | a group with `parallel: true`, called from a step |
| a phase, a heading, a `subgraph` inside one service | a `group:` |
| a `subgraph` around services | a platform, or a service if it holds steps |
| "microservice", "module", "API" | a service, inside the platform it belongs to. "Our microservices" as a whole is the landscape, or one platform |
| a participant or box | a service, client or resource; look it up in the landscape first |
| `[(db)]`, "store", "table" | a `resource` of `type: database`, called with `INSERT`, `UPDATE`, `SELECT` … |
| "publishes", "emits", a topic or queue | a call to `ev/<channel>` or the topic resource |
| a use case or service-layer step with no endpoint, run by controllers | a feature with `entry: { fn: … }`, called by the features that have one |
| a controller that turns the request into something else first | a `transform` step, `in: [request]`. The function in `fn` takes the contract's input as it is |
| "every night", "every 15 minutes" | `entry: { schedule: … }` |
| "retry", "up to 3 times", `loop` | a `rule`, or `outcome: retry` for a one-way entry. The process has no loops |
| a table of fields | the schema in the contract |
| a note, an opinion, "maybe" | nothing: list it as open |

`->>` with its `-->>` reply is **one** call: the request is `sends:`, the reply `gets:`.

## YAML to screen

| Key | Where it shows |
|---|---|
| a platform | a box on the home page; its services as boxes in lanes on its own page |
| `uses` | a line from the service on the platform and service pages; across platforms, also on the home page |
| `facing` | the lane a service is in: `client` **Client-facing**, `platforms` **Platform-facing**, `internal` **Internal services** |
| `entry` | the first box on the left of the feature page, with method and path, topic or clock |
| a step | a numbered box; `kind` sets its colour and icon, `label` its text, `does` its details |
| `group` | a box around its steps; numbers run on, or 3.1, 3.2 when step 3 calls it |
| `calls` | a line to a card on the right; `sends` and `gets` in the step's Calls table |
| `in`, `out` | `A → B` under the label, and **How it works** in the details |
| `async: true` | a dashed arrow icon on the step, **⇢ async** on a group |
| `parallel: true` | a **parallel** tag on the group |
| `next: when` | dotted lines labelled with the conditions, and a **Next** table in the details |
| `next: end`, `kind: response` | an **ends** tag |
| `effect`, publishes | rows in the **Side effects** box, and a **↗** count on the step |
| `outcome` | the **Outcome** box |
| `rules` | **Processing rules** in the details |
| `pattern` | a dotted tag with the pattern's name on the step or group; its reason and roles in the details |
| `style` of a service | **Style** in the service's details |
| a line in `code-map/`, not in the architecture YAML | **Source code** in the details, as a link; also found with ⌘K |
| `status: draft` | a dashed **DRAFT** tag on the feature's card and page |

## Example

As conversation:

> When a registrar transfers a student to another school, check with the School Directory that the new school exists. If it doesn't, reject it. Otherwise update the student, and let the other platforms know in the background.

The same as Mermaid:

```mermaid
sequenceDiagram
  Registrar web app->>Student Service: POST /students/{id}/transfer
  Student Service->>School Directory: GET /schools/{schoolId}
  alt 404
    Student Service-->>Registrar web app: 422 unknown school
  else School
    Student Service->>Student DB: UPDATE students SET school_id
    Student Service-)Event bus: student-changed
    Student Service-->>Registrar web app: 200 Student
  end
```

**Already in the registry:** `student/student`, `school/schools`, `student-db` and the channel `student-changed`. **Asked:** what happens when the School Directory is down (stop with 503), and when publishing fails (retry, then alert). **Still open:** the brief's `dual-write` gap, a crash between saving and publishing.

```bash
npm run new -- feature student/student/transfer --entry http:post --path "/students/{id}/transfer" --draft
```

Then in `features/transfer/v0/feature.yaml`:

```yaml
apiVersion: registry/v1
kind: feature
id: transfer
version: 0.1.0
status: draft
name: Transfer student
summary: Moves a student to another school, once the School Directory confirms that school.
contract: v2
entry:
  http: transfer
processes:
  - id: check-school
    kind: integration
    label: Check new school
    does: Asks the School Directory whether the new school exists.
    in: [request]
    out: [School]
    rules:
      - Timeout or 503 from the School Directory → stop with 503, nothing saved
    calls:
      - to: school/schools
        sends: GET /schools/{schoolId}
        gets: School | 404 | 503
        effect: read
    next:
      on: schools
      when:
        - 404 -> reject-school
        - else -> save-transfer
  - id: save-transfer
    kind: persistence
    label: Save transfer
    does: Points the student's row at the new school.
    in: [School]
    out: [Student]
    calls:
      - to: student-db
        sends: UPDATE students SET school_id
        gets: Student
  - id: announce-change
    kind: messaging
    label: Announce change
    does: Tells the other platforms that the student changed.
    in: [Student]
    rules:
      - Publishing fails → retry 3 times, then log and alert
    calls:
      - to: ev/student-changed
        sends: student-changed
        async: true
  - id: respond
    kind: response
    label: Respond
    does: Returns the student at the new school.
    in: [Student]
    out: 200 with the Student
  - id: reject-school
    kind: response
    label: Reject unknown school
    does: The new school is not in the School Directory.
    out: 422 unknown school
```

And the failures, in the operation's `responses:` in `contracts/v2/api.openapi.yaml`:

```yaml
"422":
  description: The new school is not in the School Directory
"503":
  description: School Directory down; nothing saved
```

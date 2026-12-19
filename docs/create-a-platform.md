# Create a platform: the Student Platform

This walkthrough builds the sample Student Platform from nothing: its resources, services, contracts, function, features and client. Follow the same order for your own platform. For every key and allowed value, see [Writing the architecture](architecture-dsl.md).

What you end up with:

```
student                      platform
├─ student-db, school-cache, reporting-db, student-events, notifications-topic
├─ student                   service (client-facing)
│   ├─ register, filter, find
│   └─ build-student-record  function
└─ reporting                 service (internal)
    └─ rollup, nightly-summary
client/web                   uses student
```

## Before you start

- Run all commands from the repository root.
- The Student Platform depends on three things outside itself: `school/schools`, `identity/auth` and `lib/shared/validate-uuid`. They already exist in this repository. In your own platform, anything you point at must exist too.
- To add one feature with its contract in a single command, use [`--entry`](architecture-dsl.md#create-a-feature-with-its-contract). This walkthrough writes each file by hand to show what is in them.
- `npm run new` creates a file from a template in the right folder. **Keep its first line** (the `# yaml-language-server` header) and replace everything below it with the content shown here.
- Features, resources, libraries, clients and contracts live in version folders. A new one starts at line `v0` (`0.1.0`, not released yet), which is where `npm run new` puts it. To release it as 1.0.0, rename the folder to `v1/`, set the version to `1.0.0` (`info.version` for a contract, the `package … .v1` suffix for a proto), and change its entry in the parent file to `v1`. The sample has been released, so its files sit in `v1/` and `v2/`. See [Versions](architecture-dsl.md#7-versions-and-explicit-loading).
- Loading is explicit: a parent file lists each child with the line it loads. `npm run new` adds that entry for you, so **keep the `features:`, `resources:` and `libraries:` maps** in `platform.yaml` and `service.yaml` when you paste the content below; later commands fill them in. Clients and global libraries are listed in `architecture/registry.yaml`.
- References are checked across files, so expect errors from `npm run check` until the last step.

The features and contracts below are shortened: every connection is there, but most field rules and descriptions are left out. The full files are in [architecture/platforms/student](../architecture/platforms/student).

## 1. Platform

```sh
npm run new -- platform student
```

`architecture/platforms/student/platform.yaml`

```yaml
apiVersion: registry/v1
kind: platform
id: student
version: 1.0.0
name: Student Platform
code: PLT-STU-001
owner: Platform team
repo: github.com/example-org/student-platform
description: Registers students and lets staff look them up and filter them.
# npm run new fills these in the next steps:
resources: {}
libraries: {}
```

## 2. Resources

The databases, caches, queues and topics the platform owns.

```sh
npm run new -- resource student/student-db
npm run new -- resource student/school-cache
npm run new -- resource student/reporting-db
npm run new -- resource student/student-events
npm run new -- resource student/notifications-topic
```

Each command also lists the resource in `platform.yaml`, so after this step it ends with:

```yaml
resources:
  student-db: v0
  school-cache: v0
  reporting-db: v0
  student-events: v0
  notifications-topic: v0
libraries: {}
```

`architecture/platforms/student/resources/student-db/v0/resource.yaml`

```yaml
apiVersion: registry/v1
kind: resource
id: student-db
version: 0.1.0
status: live
name: Student DB
type: database
detail: PostgreSQL 16 · table students
owner: Platform team
```

`architecture/platforms/student/resources/school-cache/v0/resource.yaml`

```yaml
apiVersion: registry/v1
kind: resource
id: school-cache
version: 0.1.0
status: live
name: School cache
type: cache
detail: Redis · 10 min TTL
owner: Platform team
```

`architecture/platforms/student/resources/reporting-db/v0/resource.yaml`

```yaml
apiVersion: registry/v1
kind: resource
id: reporting-db
version: 0.1.0
status: live
name: Reporting DB
type: database
detail: ClickHouse · daily rollups
owner: Platform team
```

A queue or topic also lists the message channels it carries, under `events`. Those channels are declared in step 4.

`architecture/platforms/student/resources/student-events/v0/resource.yaml`

```yaml
apiVersion: registry/v1
kind: resource
id: student-events
version: 0.1.0
status: live
name: student-events
type: topic
broker: kafka
detail: student.registered · 6 partitions
owner: Platform team
events:
  - student/student/ev/student-registered
```

`architecture/platforms/student/resources/notifications-topic/v0/resource.yaml`

```yaml
apiVersion: registry/v1
kind: resource
id: notifications-topic
version: 0.1.0
status: live
name: student-changed
type: topic
broker: sns
detail: fan-out to subscribed queues
owner: Platform team
events:
  - student/student/ev/student-changed
```

## 3. Services

`uses` lists everything a service depends on. A bare id means something in the same platform; another platform needs the full address.

```sh
npm run new -- service student/student
npm run new -- service student/reporting
```

`architecture/platforms/student/services/student/service.yaml`

```yaml
apiVersion: registry/v1
kind: service
id: student
version: 1.0.0
name: Student Service
code: SVC-STU
facing: client
owner: Platform team
runtime: Node 22 · Fastify
description: "Owns the student record: registration, lookup and filtered listing."
uses:
  - to: student-db
    how: read / write
  - to: school-cache
    how: get / set school
  - to: school/schools
    how: GET /schools
  - to: identity/auth
    how: verify staff token
  - to: student-events
    how: publish
  - to: notifications-topic
    how: publish student-changed
# npm run new fills these in step 6:
features: {}
resources: {}
libraries: {}
```

`architecture/platforms/student/services/reporting/service.yaml`

```yaml
apiVersion: registry/v1
kind: service
id: reporting
version: 1.0.0
name: Student Reporting
code: SVC-RPT
facing: internal
owner: Platform team
runtime: Python 3.12 · worker
description: Consumes registration events and keeps daily enrollment counts per school.
uses:
  - to: student-events
    how: consume student.registered
  - to: reporting-db
    how: upsert counts
# npm run new fills these in step 6:
features: {}
resources: {}
libraries: {}
```

## 4. Contracts

Write these before the features: a feature's `entry` names an operation or channel declared here.

### HTTP

Create the file yourself here (`--entry http:<method>` can also write it for you). Each feature that starts from HTTP needs an `operationId`. `webhooks:` declares messages the service sends out.

`architecture/platforms/student/services/student/contracts/v0/api.openapi.yaml`

```yaml
openapi: 3.1.0
info: { title: Student Service API, version: 0.1.0 }
paths:
  /students:
    post:
      operationId: registerStudent
      x-auth: Registrar role
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [fullName, idNumber, schoolId, age]
              properties:
                fullName: { type: string }
                idNumber: { type: string }
                schoolId: { type: string }
                age: { type: integer }
      responses:
        "201": { description: Created }
        "409": { description: idNumber already registered }
        "422": { description: schoolId not found }
    get:
      operationId: filterStudent
      x-auth: Staff role
      parameters:
        - { name: school, in: query, schema: { type: string } }
        - { name: minAge, in: query, schema: { type: integer } }
        - { name: maxAge, in: query, schema: { type: integer } }
        - { name: page, in: query, schema: { type: integer } }
      responses:
        "200": { description: OK }
        "400": { description: minAge greater than maxAge }
  /students/{id}:
    get:
      operationId: findStudent
      x-auth: Staff role
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        "200": { description: OK }
        "404": { description: No student with that id }
webhooks:
  registration-notice:
    post:
      summary: Tells partner systems a student was registered.
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                studentId: { type: string }
                schoolId: { type: string }
      responses:
        "200": { description: Subscriber received it }
```

### Messages

```sh
npm run new -- asyncapi student/student
```

Replace the whole file. Each channel becomes an event, addressed as `student/student/ev/<channel>`.

`architecture/platforms/student/services/student/contracts/v0/asyncapi.yaml`

```yaml
asyncapi: 3.0.0
info: { title: Student Service events, version: 0.1.0 }
channels:
  student-registered:
    address: student.registered
    messages:
      registered: { $ref: "#/components/messages/StudentRegistered" }
    bindings:
      kafka: {}
  student-changed:
    address: student-changed
    messages:
      changed: { $ref: "#/components/messages/StudentChanged" }
    bindings:
      sns: {}
operations:
  publishRegistered:
    action: send
    channel: { $ref: "#/channels/student-registered" }
  publishChanged:
    action: send
    channel: { $ref: "#/channels/student-changed" }
components:
  messages:
    StudentRegistered:
      payload:
        type: object
        properties:
          studentId: { type: string }
          schoolId: { type: string }
          occurredAt: { type: string, format: date-time }
    StudentChanged:
      payload:
        type: object
        properties:
          studentId: { type: string }
          schoolId: { type: string }
          change: { type: string }
```

## 5. Function

Declare a function when a piece of code is worth drawing.

```sh
npm run new -- function student/student/fn/build-student-record
```

`architecture/platforms/student/services/student/functions/build-student-record.yaml`

```yaml
apiVersion: registry/v1
kind: function
id: build-student-record
version: 1.0.0
name: buildStudentRecord
type: function
visibility: private
description: Maps a registration request and its school onto the Student record.
signature:
  input:
    - { name: request, type: RegisterStudentRequest }
    - { name: school, type: School }
  output:
    - { name: student, type: Student }
```

## 6. Features

A feature is an `entry` (how it starts), `processes` (its steps) and, when nothing replies, an `outcome`. A step's `calls` draw the lines to resources, services, events and functions.

```sh
npm run new -- feature student/student/register
npm run new -- feature student/student/filter
npm run new -- feature student/student/find
npm run new -- feature student/reporting/rollup
npm run new -- feature student/reporting/nightly-summary
```

Each command also lists the feature in its `service.yaml`, under `features:` (`register: v0`, and so on).

### Register: HTTP, with steps in groups

`group` boxes related steps. Boxes are numbered for you.

`architecture/platforms/student/services/student/features/register/v0/feature.yaml`

```yaml
apiVersion: registry/v1
kind: feature
id: register
version: 0.1.0
status: live
name: Register student
summary: Creates a student after confirming the school exists.
entry:
  http: registerStudent
processes:
  - group: Input validation
    steps:
      - id: validate-input
        kind: validation
        label: Validate input
        does: Checks required fields, formats and ranges.
      - id: check-duplicate
        kind: persistence
        label: Check duplicate
        does: Rejects an idNumber that is already registered.
        calls:
          - { to: student-db, sends: SELECT by idNumber, gets: 0 rows or 409 }
  - group: Get Additional Data
    steps:
      - id: resolve-school
        kind: integration
        label: Resolve school
        does: Gets the school from cache, or from the School Directory on a miss.
        calls:
          - { to: school-cache, sends: "GET school:{schoolId}", gets: School or miss }
          - { to: school/schools, sends: "GET /schools/{id}", gets: School or 404 }
      - id: build-record
        kind: transform
        label: Build record
        does: Maps the request and school onto the student record.
        calls:
          - { to: fn/build-student-record, sends: "{ request, school }", gets: Student }
  - group: Persistence and Response
    steps:
      - id: save-student
        kind: persistence
        label: Save student
        does: Inserts in one transaction.
        calls:
          - { to: student-db, sends: INSERT Student, gets: studentId }
      - id: publish-event
        kind: messaging
        label: Publish event
        does: Tells other systems a student was registered.
        calls:
          - { to: student-events, sends: student.registered, gets: ack }
          - { to: notifications-topic, sends: student-changed, gets: MessageId }
          - { to: ev/registration-notice, sends: POST registration-notice, gets: 2xx }
      - id: respond
        kind: response
        label: Respond
        does: Returns 201 with the saved student.
```

### Filter: HTTP, calling another platform

`architecture/platforms/student/services/student/features/filter/v0/feature.yaml`

```yaml
apiVersion: registry/v1
kind: feature
id: filter
version: 0.1.0
status: live
name: Filter students
summary: Lists students by school and age range, 50 per page.
entry:
  http: filterStudent
processes:
  - group: Input prep and validation
    steps:
      - id: validate-filters
        kind: validation
        label: Validate filters
        does: Checks the age range and page.
      - id: resolve-school-name
        kind: integration
        label: Resolve school name
        does: "Only when school is a name: turns it into school ids."
        calls:
          - { to: school/schools, sends: "GET /schools?name=", gets: "School[]" }
      - id: build-query
        kind: processing
        label: Build query
        does: Combines the filters into one SQL query.
  - group: Data persistence
    steps:
      - id: query-students
        kind: persistence
        label: Query students
        does: Reads one page and the total count.
        calls:
          - { to: student-db, sends: SELECT page and COUNT, gets: Rows + total }
  - group: Return result
    steps:
      - id: page-results
        kind: transform
        label: Page results
        does: Wraps rows in the page envelope.
      - id: respond
        kind: response
        label: Respond
        does: 200 with the page.
```

### Find: HTTP, with a library function, rules and a field map

A short feature needs no groups.

`architecture/platforms/student/services/student/features/find/v0/feature.yaml`

```yaml
apiVersion: registry/v1
kind: feature
id: find
version: 0.1.0
status: live
name: Find student
summary: Looks a student up by id, or by last name.
entry:
  http: findStudent
processes:
  - id: validate-query
    kind: validation
    label: Validate query
    does: Needs id or lastName.
    in: Query params
    out: Query
    rules:
      - At least one of id, lastName
      - Both given → id wins
    calls:
      - { to: lib/shared/validate-uuid, sends: "{ value: id }", gets: ok or INVALID_ID }
  - id: query-students
    kind: persistence
    label: Query students
    does: Reads matching rows.
    calls:
      - { to: student-db, sends: SELECT by id or name, gets: Rows }
  - id: shape-response
    kind: transform
    label: Shape response
    does: Drops internal columns.
    map:
      - { from: row.id, to: studentId }
      - { from: row.full_name, to: fullName }
  - id: respond
    kind: response
    label: Respond
    does: 200 with one student or a list.
```

### Rollup: consumes a message

Nothing replies to a message, so `outcome` says how it is acknowledged and retried.

`architecture/platforms/student/services/reporting/features/rollup/v0/feature.yaml`

```yaml
apiVersion: registry/v1
kind: feature
id: rollup
version: 0.1.0
status: live
name: Update enrollment counts
summary: Adds each new registration to its school's daily count.
entry:
  message: student/student/ev/student-registered
outcome:
  ack: after commit-offset
  retry: { attempts: 3, backoff: 5s }
  idempotency: studentId
processes:
  - id: receive-event
    kind: messaging
    label: Receive event
    does: Reads the next event from the topic.
    calls:
      - { to: student-events, sends: poll, gets: student.registered }
  - id: upsert-count
    kind: persistence
    label: Upsert count
    does: Adds one to that day's count.
    calls:
      - { to: reporting-db, sends: UPSERT counts, gets: counts row }
  - id: commit-offset
    kind: messaging
    label: Commit offset
    does: Marks the event as processed.
    calls:
      - { to: student-events, sends: commit offset, gets: ok }
```

### Nightly summary: runs on a schedule

`architecture/platforms/student/services/reporting/features/nightly-summary/v0/feature.yaml`

```yaml
apiVersion: registry/v1
kind: feature
id: nightly-summary
version: 0.1.0
status: live
name: Nightly enrollment summary
summary: Every night, totals the day's registrations per school.
entry:
  schedule:
    cron: "0 2 * * *"
    timezone: Europe/London
outcome:
  retry: { attempts: 2, backoff: 10m }
  overlap: skip
processes:
  - id: load-counts
    kind: persistence
    label: Load counts
    does: Reads yesterday's counts for every school.
    calls:
      - { to: reporting-db, sends: SELECT counts, gets: counts rows }
  - id: save-summary
    kind: persistence
    label: Save summary
    does: Stores the summary for the dashboard.
    calls:
      - { to: reporting-db, sends: INSERT summaries, gets: summary row }
```

## 7. Client

A client may only use services with `facing: client`.

```sh
npm run new -- client web
```

It also lists the client in `architecture/registry.yaml`, under `clients: { web: v0 }`.

`architecture/clients/web/v0/client.yaml`

```yaml
apiVersion: registry/v1
kind: client
id: web
version: 0.1.0
status: live
name: Registrar web app
detail: React SPA · registrar staff
uses:
  - to: student/student
    how: HTTPS · JSON
```

## 8. Check and view

```sh
npm run check
npm run dev
```

Fix problems until `check` reports `0 error(s), 0 warning(s)`. It prints the file, line and column of each one. Then open:

| Page | Address |
|---|---|
| Platform | `http://localhost:3000/platform/student` |
| Service | `http://localhost:3000/platform/student/service/student` |
| Feature | `http://localhost:3000/platform/student/service/student/feature/register` |

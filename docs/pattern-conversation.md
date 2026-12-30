# From conversation to code: choosing an architecture and its patterns

An architect, a developer and an engineer design **Borrow a book** for the Library platform: first they talk, then the agent writes the YAML, then the code is built from it in Spring Boot.

**The conversation is simulated.** One agent wrote all the voices. The commands, their output, the code and the tests are real.

## 1. The conversation

The Library platform has one service so far, Catalog: book CRUD in Spring Boot ([sample](../examples/library-catalog-spring-boot.zip)).

> **Developer:** Members should be able to borrow a book. I'd add a `LoanController`, a `LoanService` and a `LoanRepository` to Catalog, the same way we did books.

### MVC, or ports and adapters?

> **Architect:** What does Catalog decide by itself?

> **Developer:** Not much. The ISBN must be new, and copies can't be negative. The rest is saving and reading.

> **Architect:** And lending?

> **Developer:** Who may borrow, for how long, how many at once, whether a copy is left. Those rules change every year.

> **Architect:** Then they are different services. **Catalog stays MVC:** controller, service, repository. It is a thin layer over one table, and more structure would only be more files. **Loans gets ports and adapters:** the rules are the value, and they shouldn't know about HTTP, SQL or Catalog.

> **Engineer:** I like it for the tests. I can run every lending rule without starting Spring or a database.

> **Agent:** So `style: mvc` on Catalog and `style: ports-and-adapters` on Loans, a new service. What does Loans own?

> **Architect:** Members, loans and fines, in its own database. Books stay with Catalog; ask its endpoint.

### Asking Catalog for the book: adapter

> **Developer:** I'll call `GET /books/{id}` in the use case with a `RestClient`.

> **Architect:** Then Catalog's JSON and its status codes are in the middle of our rules. We'd say "is there such a book, and how many copies". One class translates that to HTTP.

> **Agent:** That is an **adapter**: our side is a port, `book-catalog`, and `catalog-client` is the only code that knows Catalog. Reason to write down: Catalog's format must not spread into the lending rules.

> **Engineer:** What if Catalog is slow?

> **Architect:** Two seconds, then 503 and nothing is saved. An unknown book is a 422.

### May this member borrow: facade

> **Developer:** That needs three reads: the member, the open loans and the unpaid fines. Blocked, five books out, or more than 10.00 in fines means no.

> **Architect:** The borrowing step should ask one question and get one answer.

> **Agent:** A **facade**, `member-standing`, in front of `members`, `open-loans` and `fines`. Which reply?

> **Architect:** 422 for an unknown member, 409 with the reason for one who may not borrow.

### How long: strategy, not inheritance

> **Developer:** Children get 14 days, adults 21. Staff keep a book until the end of the half-year. I'd make an abstract `Loan` with `ChildLoan`, `AdultLoan` and `StaffLoan`.

> **Architect:** What else is different between those loans?

> **Developer:** … Only how the due date is worked out.

> **Architect:** Then a loan isn't a different kind of thing, only its period is. And when a child turns 18, does the loan change class? Keep one `Loan` and pick the period.

> **Engineer:** Couldn't it be a table: type, days?

> **Architect:** If they were all a number of days, yes, and I'd want no pattern. Staff isn't a number. And if they borrow on 29 June? Give them the next half-year when fewer than 14 days are left.

> **Agent:** A **strategy**, `loan-period`, with three variants. Inheritance as template method would fit if the order of work were shared and a step differed. Here only the purpose is shared.

> **Engineer:** A member type with no period must fail when the app starts, not when someone borrows.

### The receipt: factory

> **Developer:** At the desk we print a slip of 32 characters a line. In the app it's one sentence. The request says which.

> **Agent:** Which one to create depends on the input, so a **factory** fits: `receipt-maker` makes a `receipt`, as `slip-receipt` or `message-receipt`.

> **Architect:** Fine. Only the maker knows the two classes.

### A pattern that isn't used

> **Engineer:** Should we cache the book? A decorator around `book-catalog` would do it without touching the rules.

> **Architect:** Is Catalog too slow today?

> **Engineer:** No. I was thinking ahead.

> **Architect:** Then no. The port is there, so we can add it the day we need it.

### What the patterns don't solve

> **Engineer:** One copy left, two people borrow it at the same moment. Both are told it's free.

> **Agent:** None of the patterns helps with that. It belongs in the flow: count and save together, one loan per book at a time.

> **Architect:** Yes. All copies out is a 409. And two requests of one member at the same moment could end at six books; I accept that.

### What was decided

| Question | Decision | Why |
|---|---|---|
| Catalog | `style: mvc` | Little to decide, one table |
| Loans | `style: ports-and-adapters` | The rules are the value and change every year |
| Ask Catalog for the book | adapter | Its format must not spread |
| May the member borrow | facade | Three reads, one answer |
| How long | strategy | Each type works out the date its own way. **Inheritance rejected**; a table would do if all were a number of days |
| The receipt | factory | The request decides which one is made |
| Cache the book | **no pattern** | Nobody needs it yet |
| Last copy, two requests | a rule on the saving step | It changes what happens, so it isn't a pattern |

## 2. The YAML

The design is in [examples/library-loans/design](../examples/library-loans/design). The style is one line in `service.yaml`, and each pattern sits on the step that uses it:

```yaml
  - id: set-due-date
    kind: processing
    label: Work out the due date
    does: Lets the loan period of the member's type work out the date from today.
    in: [Member]
    out: [DueDate]
    rules:
      - child 14 days, adult 21 days
      - staff until the next 30 June or 31 December; fewer than 14 days away → the one after it
      - A member type without a period stops the app from starting
    pattern:
      use: strategy
      why: Each member type works out the date its own way, and these rules change every year.
      roles:
        strategy: loan-period
        variant: [child-period, adult-period, staff-period]
```

`npm run check` first gave two problems: the database was a draft that a service can't load, and the call to Catalog didn't say that it only reads. After fixing both: 0 errors, 0 warnings.

The brief turns the pattern into a guide for the builder:

```text
- **Strategy** at Work out the due date. Why: Each member type works out the date its own way, and these rules change every year.
   - strategy, what every way has in common: loan-period (`src/main/java/com/example/loans/domain/LoanPeriod.java#LoanPeriod`)
   - variant, the ways: child-period (`src/main/java/com/example/loans/domain/ChildPeriod.java#ChildPeriod`), adult-period (`src/main/java/com/example/loans/domain/AdultPeriod.java#AdultPeriod`), staff-period (`src/main/java/com/example/loans/domain/StaffPeriod.java#StaffPeriod`)
   - guide: its own code uses loan-period
   - guide: each of child-period, adult-period, staff-period implements loan-period
   - guide: its own code does not depend on child-period, adult-period, staff-period
```

**What the agent chose itself**, because the conversation didn't say:

| Choice | Value |
|---|---|
| Catalog answers with an error, or with something unusable | the same as no answer: 503 |
| Several reasons to refuse | the first of blocked, five books, fines |
| Which day is today | the library's time zone, a setting; UTC until it is set |
| Who may call it | anyone, like Catalog. **Open: there is no login** |

In a real design the architect answers these before any code is written.

## 3. The code

The app is in [examples/library-loans/app](../examples/library-loans/app). The order was: domain, ports, the use case, adapters, wiring.

```text
domain        DueDates, LoanPeriod ← ChildPeriod, AdultPeriod, StaffPeriod
              ReceiptMaker → Receipt ← SlipReceipt, MessageReceipt
application   BorrowBook, MemberStanding, and the ports BookCatalog, Members, OpenLoans, Fines, LoanStore
adapters      web, catalog, db, and config: the only place that names every part
```

All 58 tests pass on H2. The 15 that use a database also pass on PostgreSQL 16.

- **The rules run without Spring.** The Engineer's wish: `BorrowBookTest` covers every refusal with a few lambdas as ports.
- **Every loan period takes the same test**, on every day of two years: at least 14 days.
- **The last copy.** Eight requests at once for two copies, ten rounds: always two loans. With the lock taken out, the same test fails.
- **Catalog was a stand-in** with the format of its real response. The two apps were not run together.

## 4. Does the code match the design?

The registry says whether everything the design links to exists:

```bash
npm run -s code -- verify library/loans --repo examples/library-loans/app
```

```text
library/loans: built 24 of 24 linked · 6 step(s) with no link (--all lists them)
```

It doesn't judge whether the code follows the patterns. That is for the project, with its own build, tests, review and tools. This one added ArchUnit for its layers. Mistakes were planted, one at a time, to see what its build finds:

| Mistake | Found by the build? |
|---|---|
| The use case holds a `CatalogClient` instead of the port | yes, by ArchUnit |
| The use case makes a `SlipReceipt` itself | yes, by the compiler: the class is only visible in its package |
| `DueDates` makes a `StaffPeriod` for staff | **no**: the result is the same |
| The use case also holds `Fines`, next to the facade | **no** |

The last two are for review.

An earlier version of `code verify` did judge patterns, by looking for names in files. It was taken out: it called correct Go, Python and TypeScript code broken, because each language ties a class to its interface in its own way, and it still missed real mistakes.

## 5. What the process taught us

| Seen here | Now in |
|---|---|
| Nothing told an agent when a pattern fits, or when none does | new guide [patterns.md](patterns.md), new skill `choose-pattern` |
| A strategy for "14, 21 or 60 days" would be three classes for three numbers | `patterns.md`: when only a value differs, use a table |
| Lock, timeout and order came up as if they were patterns | `patterns.md` and `AGENTS.md`: what changes the flow is written in the flow |
| "Use a facade here" had no recipe | [write-design.md](write-design.md), skill `write-design` |
| People talk about MVC or hexagonal while describing a feature | [from-conversation.md](from-conversation.md), skill `architecture-from-conversation` |
| Nobody asked whether a pattern is needed | a review question in [design-first.md](design-first.md) |
| The builder needs an order: interface, variants, user, wiring | `design-first.md`, `patterns.md`, skill `build-from-blueprint` |
| "Today" needs a time zone, and the design didn't say | the list "Ask before building" in `design-first.md` |
| Parts and layers need links, and the step must link to the user of the pattern, not the wiring | [code-mapping.md](code-mapping.md), skill `map-code` |
| A pattern check in the registry can't fit every language | none: `patterns.md` says what build, review and the project's own tools each find |
| A strategy on a group looked like three steps in a row | `check` refuses it; `patterns.md`: prefer one step with parts |

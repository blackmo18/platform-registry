# Sample: ports and adapters with four design patterns

**Borrow a book**, the second service of the Library platform: its design, and the Spring Boot app built from it. How the design came about is in [pattern-conversation.md](../../docs/pattern-conversation.md).

| Step | Pattern | In the code |
|---|---|---|
| Find the book | adapter | `BookCatalog` ← `CatalogClient` |
| Check the member | facade | `MemberStanding` in front of `Members`, `OpenLoans`, `Fines` |
| Work out the due date | strategy | `LoanPeriod` ← `ChildPeriod`, `AdultPeriod`, `StaffPeriod`; `DueDates` picks |
| Make the receipt | factory | `ReceiptMaker` makes a `SlipReceipt` or a `MessageReceipt` |

- `design/`: the YAML and its code links
- `app/`: Java 21, Spring Boot 3.5, PostgreSQL

## See the design in the registry

Loans asks Catalog for the book, so load that design first.

1. Unzip [library-catalog-spring-boot.zip](../library-catalog-spring-boot.zip) and copy its `design/architecture` and `design/code-map` into the root of the registry.
2. Copy `design/architecture` and `design/code-map` of this folder there too. They only add files.
3. Under `uses:` in `architecture/clients/web/v1/client.yaml`, add:

   ```yaml
     - to: library/catalog
       how: HTTPS
     - to: library/loans
       how: HTTPS
   ```

4. `npm run check`, then `npm run dev`, and open `/platform/library/service/loans/feature/borrow-book`.

Is all the code there that the design links to?

```bash
npm run -s code -- verify library/loans --all --repo examples/library-loans/app
```

## Run the tests

```bash
cd app && mvn test
```

`ArchitectureTest` keeps the layers apart with ArchUnit. That is this project's own choice; the registry doesn't check it.

They need no Docker: H2 stands in for PostgreSQL, and a small HTTP server for Catalog. To run them on PostgreSQL, set `TEST_DB_URL`, `TEST_DB_USERNAME` and `TEST_DB_PASSWORD`.

## Run the app

It needs a PostgreSQL database `loans` (`DB_URL`, `DB_USERNAME`, `DB_PASSWORD`) and Catalog at `CATALOG_URL`, by default `http://localhost:8080`. `LIBRARY_TIME_ZONE` decides which day "today" is; the default is UTC.

```bash
cd app && mvn spring-boot:run
```

Nothing adds members yet, so insert one:

```sql
INSERT INTO members (id, name, type, blocked) VALUES ('6a1f1c5e-0000-4000-8000-000000000001', 'Ada', 'adult', false);
```

```bash
curl -i localhost:8081/loans -H 'Content-Type: application/json' \
  -d '{"memberId":"6a1f1c5e-0000-4000-8000-000000000001","bookId":"<id of a book in Catalog>","receipt":"slip"}'
```

Like Catalog, it has no login: anyone who can reach it can borrow for any member. Don't put it online as it is.

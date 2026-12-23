# Sample: Student Service

Real code for two features of the sample design, `student/student/register` and `student/student/find`, so that code links, `code where`, `code find` and `code verify` have something true to point at. It isn't a server: no framework, no database. What the design calls (database, cache, queues) is passed in as `Deps`, and the tests pass fakes.

One file per part of the diagram; `code-map/student/student.yaml` links each step to its function. Run from the registry's root:

```bash
npx vitest run examples
```

```bash
npm run -s code -- verify student/student --repo .
```

The tests in `test/` follow **What to check** of the feature's brief (`npm run -s context -- student/student/register`).

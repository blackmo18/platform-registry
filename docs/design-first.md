# Design first: the diagram as blueprint

For a service or feature that doesn't exist yet. The YAML is reviewed before there is code, guides the build, and afterwards is the map of the finished code.

| Stage | Done when | Command |
|---|---|---|
| 1. Landscape: platforms, services, who uses whom | the home and platform pages read right to the architect | `npm run -s context` |
| 2. Contracts: requests, events, errors | `npm run check` says 0 errors, 0 warnings | `npm run new -- feature <p>/<s>/<f> --entry <kind> --draft` |
| 3. Process: steps, calls, failure paths | every gap in the brief is fixed or explained | `npm run -s context -- <p>/<s>/<f>` |
| Review: the architect approves | every problem is fixed, accepted or open, and the architect said yes | see [Review and approve](#review-and-approve) |
| 4. Plan the code: each step names its file and function | every step to be written has a link in `code-map/` | `npm run -s code -- set <f>#<step> <path#symbol> --planned` |
| 5. Build one step at a time | `verify` counts the step as built | `npm run -s code -- verify <p>/<s> --repo <checkout>` |
| 6. Ship | nothing is "not built yet" | `npm run versions -- <p>/<s>/<f>@v<n> --status live --repo <checkout>` |

Stages 1 to 3 follow [from-conversation.md](from-conversation.md). For all six in one example, with a design that is rejected first, read [design-conversation.md](design-conversation.md).

## Review and approve

`check` with 0 errors means the files are well formed, not that the design is right. **No code is planned or written until the architect approves.** If someone asks to start before that, say so.

1. Give the architect the page's link and what is open: the brief's gaps, `TODO`s, values you chose yourself, and anything you noticed. Don't approve it yourself.
2. For each problem found, keep one numbered line: what is wrong, at which step, who found it. If the design is not approved, change the draft in place, then go through the same list again.
3. Each line ends as one of three:

   | Ends as | Write |
   |---|---|
   | fixed | the change in the YAML or the contract |
   | accepted | a rule on the step it is about, in plain words: "A crash here loses the event; accepted for now" |
   | open | a line in your answer, with who decides. Not a YAML comment: neither the page nor the brief shows those |

4. For a design with real alternatives, keep the reasons in `docs/review/<date>-<feature>-design.md`.

**Questions for the architect.** The brief finds few of these. The agent may name one in a line, and writes the answer only once it is given.

- Two of the same request at the same moment: what stops both?
- A step fails after something was saved: what does the caller see, and what does a second try do?
- What does the reply wait for, and what if that part is slow or down? After how long do we stop waiting?
- The same message or request arrives twice: how is it recognised?
- Is a stored value going to be wrong later (an age, a copied name)?
- Who may call it, and which step checks that?
- Which data belongs to someone else, and do we use what they offer for it?
- Does a job or a retry ever stop, and who is told?

An accepted risk can still turn out wrong. Test it, and go back to the design if it does.

## While it is a draft

- `status: draft` means designed, not served. The page and card show a dashed **DRAFT** tag, and its details say **Source code (planned)**.
- A draft may be the line its service loads only while the feature has no served line. To redesign a feature that is served, start its next line with `npm run versions -- <feature> --major`.
- `repo:` in service.yaml may name a repo that is still empty.

## Building a step

1. Read the brief, and the page of each function a step calls. The step's `in` and `out` are the function's parameters and result, its `calls` are what it may touch, its `rules` are its conditions.
2. Write the function at the planned place, and tests from the brief's **What to check** items for that step.
3. Run `verify`. It says `built`, `not built yet` or, for a line that is live, `broken`. `unsure` means the name is there but no declaration was found, so look yourself. Then a count, and the next step to build.

**If building shows that the design is wrong, stop.** Propose the YAML change, agree on it, change the YAML, then go on. If only the place differs, correct the link with `code set`. Never let the code differ quietly.

`verify` proves that the planned files and functions exist, not that they do what the step says. The tests do that.

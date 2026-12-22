# Does looking code up by script save anything?

Measured on 2026-12-22, to decide which rules in `AGENTS.md` under "Finding the code of a step" to keep.

**Answer:** it saves reading, not time. With the scripts an assistant read about 39% less text and every answer was right, but so was every answer without them, and the scripts were slower on five questions of six.

## How

Two open-source repos: Datasette 0.64.8 (Python, 81 source files) and Gogs 0.13.0 (Go, 1,813 files). Each got a six-step feature with five steps linked. Three questions per repo, each asked of two fresh AI agents: one with the rules, one with only its own tools. 12 runs; the plan allowed 24.

- **Text read** is what the tools returned, in characters.
- **Tokens** is the whole run. About 76,600 of each is fixed startup context, the same for both.

| Question | Text read: scripts | own tools | Tokens: scripts | own tools | Seconds: scripts | own tools |
|---|---|---|---|---|---|---|
| Small repo, linked step | 3,021 | 8,862 | 84,266 | 87,358 | 8.9 | 6.7 |
| Small repo, stack trace | 15,249 | 20,816 | 88,570 | 90,707 | 14.2 | 11.3 |
| Small repo, unlinked step | 4,921 | 15,879 | 84,801 | 89,552 | 9.7 | 7.4 |
| Large repo, linked step | 6,376 | 10,557 | 86,471 | 88,539 | 8.1 | 10.2 |
| Large repo, stack trace | 5,591 | 5,790 | 86,118 | 86,260 | 11.9 | 9.6 |
| Large repo, unlinked step | 16,349 | 22,157 | 91,748 | 94,504 | 13.9 | 9.0 |
| **Total** | **51,507** | **84,061** | **521,974** | **536,920** | **66.7** | **54.2** |

About 2,500 tokens saved per question, or 3% of the whole run.

## What it means

- **`where` for a linked step is worth it.** One command, one line, the right place.
- **`find -` on a stack trace saves little.** A trace already names the file. What it adds is the step of the diagram, which a search of the code can't give.
- **Unlinked steps gain nothing from the scripts.** Both agents found the code by their own search, so the difference there is chance. Saving the answer with `set` is what makes the next lookup cheap.
- **`suggest` was dropped.** It guessed code for unlinked steps from shared words. With the links hidden, the right function was among its three guesses for 4 of 10 steps, and first for 2.

## Limits

- One run per question and method: enough to see a direction, not to trust a percentage.
- Both repos are public, and the agents searched for some exact function names at once, so they probably knew the code. A private codebase should favour the scripts more. That is not measured.
- The 200-file line between "small" and "large" was not tested. It only decides whether an exact name is grepped first.
- The cost of writing the links is not counted.

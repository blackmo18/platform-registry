# Design patterns and styles: choose, write, build

For an architect who wants the code behind a step, group or service arranged in a certain way, and for the agent that writes and builds it. The keys and roles are in the reference: [Patterns](architecture-dsl.md#patterns), [Styles](architecture-dsl.md#styles). A worked example with Spring Boot is in [pattern-conversation.md](pattern-conversation.md).

**A pattern says how code is arranged, not what happens.** If a caller could notice the difference, it belongs in the flow.

| Asked for | Write |
|---|---|
| retry, timeout, order, lock, "only once" | a rule on the step |
| queue, publish and subscribe, outbox | calls and features |
| side by side | `parallel: true` |
| reuse in several features | a function or library |

## Choose a style for the service

| Ask | Answer | `style` |
|---|---|---|
| What does the service decide by itself? | little: it checks fields, reads and saves | `mvc` |
| | rules that change, or several outside systems | `ports-and-adapters` |

Leave `style` out when neither fits. Two services of one platform may differ.

## Choose a pattern for a step or group

Start from the problem, never from the pattern.

| What you hear or see | Pattern | Rather not when |
|---|---|---|
| "their format", "their error codes", a system that may be replaced | `adapter` | it is our own database behind a plain repository |
| one answer needs three reads or calls | `facade` | there is one part to hide |
| "depends on the type", each type does it differently | `strategy` | the types differ only in a **value**: use a table |
| the request decides which kind of thing is made | `factory` | there is one kind |
| "always the same order, but step 2 differs"; "inheritance" | `template-method` | only the purpose is shared, not the order: `strategy` |
| add caching, logging or timing without touching the work | `decorator` | nobody needs it yet, or it changes the answer: write it in the flow |

**"I'd use inheritance."** Ask what the children share. A fixed order of work: `template-method`. Only the purpose: `strategy`. And can a thing change its type later, as a child member becomes an adult? Then it should not be a subclass.

### When not to use one

- There is one variant today. Wait for the second.
- The reason is "we may need it". An interface can be added the day it's needed.
- You can't write `why:` as a problem of this step. "Clean code" is not one.

"No pattern" is a decision too. Say it in the answer or the review, so it isn't raised again.

## Write it

1. The person asks for the pattern or agrees to it. An agent may suggest one in a line, never write it unasked.
2. Put `pattern:` on the step whose code uses it. On a group, the variants are its steps; on a step they are parts.
3. `why:` is the problem, in the words of whoever decided.
4. `npm run check`, then read **Patterns** in the brief: do the rules say what you mean?

## Build it

1. **Interface first**, named after what the step needs (`BookCatalog`), not after what is behind it (`CatalogHttpClient`).
2. **Each variant or adapter** with its tests, one file each. For `strategy` and `template-method`, one test runs against every variant.
3. **The code that uses it.** It names the interface only.
4. **The wiring**, in one place. It may name every part.
5. **Link** the step to the code that uses the pattern, and each part to its own: `npm run -s code -- set <feature>#<step>/<part> <path#symbol>`. For a style, link each layer to its folder.
6. `npm run -s code -- verify <service> --repo <checkout>`: every pattern `holds`.

A pattern that gets in the way while building is a design question. Stop and ask, as in [Building a step](design-first.md#building-a-step).

### In Spring Boot

| In the design | In the code |
|---|---|
| `ports-and-adapters` | packages `domain`, `application` (ports in `application.port`), `adapters`. No Spring in the first two; a `@Configuration` class in `adapters` makes their objects |
| `mvc` | packages `controller`, `service`, `repository` |
| `adapter` | an interface, and one class with the `RestClient`, its timeout, the DTO and the status codes |
| `facade` | a class that gets the parts in its constructor |
| `strategy` | an interface that says which type it is for, and a class that picks. Give that class the whole list, and let its constructor fail on a missing or double type: the app then doesn't start |
| `factory` | one class with a `switch` over an enum, without `default`: a new kind then doesn't compile until it is handled |
| `template-method` | an abstract class with a `final` method that fixes the order |
| `decorator` | a class that implements the interface and takes another one; only the wiring knows it's there |

## What `verify` can and can't see

It reads names. It finds a step that names a variant, a variant that doesn't use its interface, and a layer that uses one it shouldn't.

It does not find:

- the same decision made a second time without the pattern, such as `if (type == CHILD)` next to a strategy
- an interface that leaks what it hides, such as a port that returns the other system's JSON
- a name reached through reflection, a string or a wildcard import

Look for these in review. An architecture test in the service (ArchUnit for Java) sees compiled dependencies and is worth having next to `verify`.

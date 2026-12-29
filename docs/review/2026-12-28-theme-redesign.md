# Theme redesign: light and dark

**Status: built.** The source is the "Breadcrumb redesign" canvas: board A, "Quiet path (dark)", and board D, "Quiet path (light)". The owner chose Quiet path for the breadcrumbs.

The canvas holds no theme JSON, only the drawn boards, so the values below were read from their markup. All of them live in one place, the `:root` block of `src/ui/theme.css`, as `light-dark(<light>, <dark>)` pairs.

## Taken from the boards

| Token | Light | Dark | Used for |
|---|---|---|---|
| `--bg` | `#ffffff` | `#0f0f0f` | canvas and page |
| `--band` | `#ffffff` | `#161616` | top bar (light has a border under it) |
| `--panel` | `#ffffff` | `#161616` | cards, panels, dialogs |
| `--ink` | `#0a0a0a` | `#f2f2f2` | text |
| `--dot` | `#e5e7eb` | `#262626` | canvas dots |
| `--sep` | `#9ca3af` | `#8a8a8a` | breadcrumb chevrons |
| `--acc` | `#15803d` | `#22c55e` | links, selection, primary buttons |
| `--on-acc` | `#ffffff` | `#0a0a0a` | text on `--acc` |
| `--under` | `#16a34a` | `#22c55e` | underline of the current page |
| `--ctl`, `--ctl-bg` | `#d1d5db`, `#ffffff` | `#ffffff30`, `#ffffff10` | top bar buttons |

## Worked out, because the boards do not show them

| Token | Light | Dark | Why |
|---|---|---|---|
| `--mute` | `#4b5563` | `#a3a3a3` | The chevron grey is too faint for small text. |
| `--line` | `#e5e7eb` | `#2e2e2e` | Light is the top bar's border. In dark the dot colour hardly shows as a border on `#161616`. |
| `--accs` | `#dcfce7` | `#12301d` | A tint of the green, for the picked search result and an active platform filter. |
| `--hover` | `#f3f4f6` | `#262626` | Canvas and panels are now both white, so a hover needs its own colour. |
| `--c-cache`, `--c-transform` | `#db2777` | `#f472b6` | Both were green and would look like features and selection, which now use the green accent. They never share a legend. |

The other kind colours (service, database, queue, …) keep their values: they carry meaning in the legends and read on both backgrounds.

## Behaviour

- **Breadcrumbs.** Plain links with chevrons; the current page is underlined in green. The line slides to the link being hovered or focused with the keyboard, and back to the current page when the pointer or focus leaves the path. Hover and keyboard focus turn only the text green (the owner preferred this to a tinted background); pressing makes the letters glow faintly, with nothing drawn behind them.
- **Theme button.** Both boards have one in the top bar. With no choice made, the page follows the system. A click is kept in localStorage (`platform-registry-theme`) and applied by a script in `<head>`, so a reload does not flash the other theme.
- **API reference.** Swagger UI only draws for light backgrounds, so it stays light in both.

The "Add student" and "Cancel" buttons on the boards are examples with no counterpart in the app, so they are left out.

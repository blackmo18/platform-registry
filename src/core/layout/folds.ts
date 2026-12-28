/**
 * What a page's layout says about its fold buttons: the ids that differ from how the page starts, true for
 * open and false for folded. A card not listed keeps its default, so new cards and changed defaults still work.
 */
export type Folds = Record<string, boolean>;

/** The folded ids: those the page starts with, changed by the layout. */
export function closedWith(defaults: readonly string[], folds?: Folds): Set<string> {
  const closed = new Set(defaults);
  for (const [id, open] of Object.entries(folds ?? {})) {
    if (open) closed.delete(id);
    else closed.add(id);
  }
  return closed;
}

/** What to keep for the folded ids on screen: only what differs from the start, for ids the page has; undefined when nothing does. */
export function foldsOf(defaults: readonly string[], closed: ReadonlySet<string>, all: ReadonlySet<string>): Folds | undefined {
  const start = new Set(defaults);
  const changed = [...new Set([...start, ...closed])].filter((id) => all.has(id) && start.has(id) !== closed.has(id));
  return changed.length ? Object.fromEntries(changed.map((id) => [id, !closed.has(id)])) : undefined;
}

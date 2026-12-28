/**
 * The landing page's platform filter: which platforms are opened up, and whether the platforms they connect to
 * are hidden. It lives in the URL (`/?platforms=fees,student&only=1`), so a filtered view can be shared.
 */
export interface HomeFilter {
  platforms: string[];
  /** Hide the platforms the picked ones connect to. */
  only: boolean;
}

type Query = Record<string, string | string[] | undefined>;

/** The filter in a query, with unknown platforms left out, in one fixed order, so each view has one cache entry. Null: show everything. */
export function parseHomeFilter(query: Query, known: readonly string[]): HomeFilter | null {
  const asked = new Set([query.platforms ?? []].flat().flatMap((v) => v.split(",")).map((v) => v.trim()));
  const platforms = known.filter((p) => asked.has(p)).sort();
  return platforms.length ? { platforms, only: query.only === "1" } : null;
}

export const homeUrl = (f: HomeFilter | null) => (f?.platforms.length ? `/?platforms=${[...f.platforms].sort().join(",")}${f.only ? "&only=1" : ""}` : "/");

/** The page key, which also names its layout file: `home`, `home/with/fees/student` or `home/only/fees`. */
export const homeKey = (f: HomeFilter | null) => (f ? ["home", f.only ? "only" : "with", ...f.platforms].join("/") : "home");

/** Whether a page key is the landing page's, for platforms that exist. */
export function isHomeKey(key: string, known: readonly string[]) {
  if (key === "home") return true;
  const [home, mode, ...platforms] = key.split("/");
  if (home !== "home" || (mode !== "with" && mode !== "only")) return false;
  const f = parseHomeFilter({ platforms, only: mode === "only" ? "1" : undefined }, known);
  return !!f && homeKey(f) === key;
}

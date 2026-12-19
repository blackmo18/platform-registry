import { withoutVersion } from "./address";
import type { Feature, VersionRef } from "./model/types";

/** A feature's name with its line once it has more than one: "Register student v1". */
export const lineName = (f: Feature) => ((f.versions?.length ?? 0) > 1 ? `${f.name} v${f.major}` : f.name);

/** Names of several features, each feature once, with the lines in the list: "Register student (v1, v2)". */
export function namesWithLines(features: Feature[]): string {
  const byFeature = new Map<string, Feature[]>();
  for (const f of features) byFeature.set(withoutVersion(f.address), [...(byFeature.get(withoutVersion(f.address)) ?? []), f]);
  return [...byFeature.values()]
    .map((list) => (list[0].versions.length > 1 ? `${list[0].name} (${list.map((f) => `v${f.major}`).sort().join(", ")})` : list[0].name))
    .join(", ");
}

/** What tells two lines of one feature apart in node ids: "register" for the current line, "register@v1" for another. */
export const lineKey = (f: Feature) => f.address.split("/").pop()!;

/** "2.0.1 · current", "1.1.1 · deprecated until 2027-06-30". */
export const versionText = (v: Pick<VersionRef, "version" | "status" | "sunset">) => `${v.version} · ${v.status}${v.sunset ? ` until ${v.sunset}` : ""}`;

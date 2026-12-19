import { withoutVersion } from "./address";
import type { Feature } from "./model/types";

/** A feature's name with its line once it has more than one: "Register student v1". */
export const lineName = (f: Feature) => (f.versions.length > 1 ? `${f.name} v${f.major}` : f.name);

/** Names of several features, each feature once, with the lines in the list: "Register student (v1, v2)". */
export function namesWithLines(features: Feature[]): string {
  const byFeature = new Map<string, Feature[]>();
  for (const f of features) byFeature.set(withoutVersion(f.address), [...(byFeature.get(withoutVersion(f.address)) ?? []), f]);
  return [...byFeature.values()]
    .map((list) => (list[0].versions.length > 1 ? `${list[0].name} (${list.map((f) => `v${f.major}`).sort().join(", ")})` : list[0].name))
    .join(", ");
}

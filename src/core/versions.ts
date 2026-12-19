import { listedIn, withoutVersion, type Address } from "./address";
import type { Feature, Lifecycle, VersionRef } from "./model/types";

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

/** "2.0.1 · default", "1.1.1 · deprecated until 2027-06-30". The default line is the one its parent loads. */
export const versionText = (v: Pick<VersionRef, "version" | "status" | "sunset">) => `${v.version} · ${v.status === "current" ? "default" : v.status}${v.sunset ? ` until ${v.sunset}` : ""}`;

/** Whether this is the line the parent loads: its address has no @v<n>. */
export const isDefaultLine = (a: Address) => a === withoutVersion(a);

/** "v2 · 2 versions" once there is more than one line, else "". */
export const linesTag = (e: Pick<Lifecycle, "major" | "versions">) => ((e.versions?.length ?? 0) > 1 ? `v${e.major} · ${e.versions.length} versions` : "");

/** Where the default line is named: "platforms/student/services/student/service.yaml → features.register". */
export function loadedBy(a: Address): string | null {
  const where = listedIn(a);
  return where ? `${where.file} → ${where.key}.${where.id}` : null;
}

/** The details rows every versioned entity shows: its version, where the default is named, its other lines. */
export function lineRows(e: Pick<Lifecycle, "major" | "status" | "sunset" | "versions"> & { address: Address; version: string }): [string, string][] {
  const others = (e.versions ?? []).filter((v) => v.address !== e.address);
  const where = loadedBy(e.address);
  return [
    ["Version", versionText(e)],
    ...(where ? [["Default named in", `architecture/${where}`] as [string, string]] : []),
    ...(others.length ? [["Other lines", others.map((v) => `v${v.major} (${v.status === "current" ? "default" : v.status})`).join(", ")] as [string, string]] : []),
  ];
}

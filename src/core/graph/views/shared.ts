import type { Address } from "../../address";
import type { Entity, FunctionEntity, Missing, Model } from "../../model/types";
import { box } from "../build";
import { nodeId } from "../ids";
import { chipOf, functionInfo, infoOf, missingInfo, subOf, variantOf } from "../info";
import type { GraphNode } from "../types";
import { calledSub, type Viewer } from "./calls";

/**
 * The node for something a service or feature depends on: a dependency (`dep:`), a function (`fn:`)
 * or a missing target (`missing:`). Used by every view so a dependency looks the same everywhere.
 */
export function dependencyNode(m: Model, target: Address | null, missing: Missing | undefined, viewer: Viewer, sub?: string): GraphNode {
  if (!target || !m.entities[target]) {
    const miss = missing ?? { ref: target ?? "?", reason: "not found" };
    return box(nodeId.missing(miss.ref), { variant: "missing", label: `Missing: ${miss.ref}`, sub: miss.expectedFile ?? miss.reason, missing: true, info: missingInfo(miss) });
  }
  const e = m.entities[target];
  if (e.kind === "function") return functionNode(m, e, sub);
  return box(nodeIdFor(e), { variant: variantOf(e, viewer), label: e.name, sub: sub ?? calledSub(m, e, viewer), reach: chipOf(e), draft: (e.kind === "feature" && e.status === "draft") || undefined, info: infoOf(m, e, viewer) });
}

export function functionNode(m: Model, fn: FunctionEntity, sub?: string): GraphNode {
  return box(nodeId.fn(fn.address), { variant: "function", label: fn.name, sub: sub ?? subOf(fn), essential: fn.essential, final: fn.final ? (fn.final.changed ? "changed" : "final") : undefined, info: functionInfo(m, fn) });
}

export function nodeIdFor(e: Entity): string {
  return e.kind === "function" ? nodeId.fn(e.address) : nodeId.dep(e.address);
}

/** The id a dependency node gets, whether or not it resolved. */
export const depId = (m: Model, to: Address | null, ref: string) => (to && m.entities[to] ? nodeIdFor(m.entities[to]) : nodeId.missing(ref));

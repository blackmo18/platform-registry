"use client";
import { create } from "zustand";
import type { Graph } from "@/core/graph/types";

/**
 * What is lit on the canvas. Each node and edge subscribes to its own slice of this store,
 * so selecting a node re-renders only the nodes and edges whose state actually changes.
 */
interface Highlight {
  sel: string | null;
  keep: ReadonlySet<string> | null;
  lit: ReadonlySet<string> | null;
}

export const useHighlight = create<Highlight>(() => ({ sel: null, keep: null, lit: null }));

export type NodeState = "sel" | "near" | "dim" | "";
export type EdgeState = "lit" | "dim" | "";

export const useNodeState = (id: string): NodeState =>
  useHighlight((s) => (s.sel === id ? "sel" : !s.keep ? "" : s.keep.has(id) ? "near" : "dim"));

export const useEdgeState = (id: string): EdgeState => useHighlight((s) => (!s.lit ? "" : s.lit.has(id) ? "lit" : "dim"));

/**
 * The highlight for a selected or hovered node. A view can name exactly what a node lights
 * (graph.focus, e.g. a step lights its calls and dependencies); otherwise a node lights its neighbours.
 */
export function highlightFor(graph: Graph, sel: string | null, hover: string | null): Highlight {
  const key = hover ?? sel;
  if (!key) return { sel: null, keep: null, lit: null };
  const focus = graph.focus?.[key];
  if (focus) {
    const keep = new Set(focus);
    const lit = new Set(graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)).map((e) => e.id));
    return { sel: hover ? null : sel, keep, lit };
  }
  const touching = graph.edges.filter((e) => e.source === key || e.target === key);
  return { sel, keep: new Set([key, ...touching.flatMap((e) => [e.source, e.target])]), lit: new Set(touching.map((e) => e.id)) };
}

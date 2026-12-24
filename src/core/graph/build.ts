import type { GraphEdge, GraphNode, NodeData } from "./types";

/** Small constructors so builders read as a list of what is on screen. Positions are filled in by layout. */
export const box = (id: string, data: NodeData): GraphNode => ({ id, type: "box", position: { x: 0, y: 0 }, data });

export const edge = (source: string, target: string, opts: Partial<GraphEdge> = {}): GraphEdge => ({
  id: `${source}->${target}`,
  source,
  target,
  arrow: true,
  ...opts,
});

/** Adds a node once; later calls with the same id are ignored. */
export function nodeSet() {
  const map = new Map<string, GraphNode>();
  return {
    add(n: GraphNode) {
      if (!map.has(n.id)) map.set(n.id, n);
      return n.id;
    },
    has: (id: string) => map.has(id),
    list: () => [...map.values()],
  };
}

/** Two texts as one list, each part once. */
const joined = (a: string | undefined, b: string | undefined) => [...new Set([a, b].flatMap((t) => t?.split(" · ") ?? []))].join(" · ") || undefined;

/** Adds an edge once, merging labels and details when two relations link the same pair. "owns" gives way to what the pair does. */
export function edgeSet() {
  const map = new Map<string, GraphEdge>();
  return {
    add(e: GraphEdge) {
      const hit = map.get(e.id);
      if (!hit) return void map.set(e.id, e);
      const detail = joined(hit.detail ?? hit.label, e.detail ?? e.label);
      if (e.label !== "owns") hit.label = hit.label === "owns" ? e.label : joined(hit.label, e.label);
      if (detail !== hit.label) hit.detail = detail;
    },
    list: () => [...map.values()],
  };
}

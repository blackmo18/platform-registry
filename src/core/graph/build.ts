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

/** Adds an edge once, merging labels when two relations link the same pair. */
export function edgeSet() {
  const map = new Map<string, GraphEdge>();
  return {
    add(e: GraphEdge) {
      const hit = map.get(e.id);
      if (!hit) map.set(e.id, e);
      else if (e.label && hit.label && !hit.label.split(" · ").includes(e.label)) hit.label = `${hit.label} · ${e.label}`;
      else if (e.label && !hit.label) hit.label = e.label;
    },
    list: () => [...map.values()],
  };
}

import ELK from "elkjs/lib/elk.bundled.js";
import type { Graph, GraphNode } from "../graph/types";

/** Box sizes, shared with the node styles. */
export const BOX = { w: 230, h: 78, bigW: 260, bigH: 96 };

const elk = new ELK();
const base = {
  "elk.algorithm": "layered",
  "elk.layered.spacing.nodeNodeBetweenLayers": "110",
  "elk.spacing.nodeNode": "34",
  "elk.layered.spacing.edgeNodeBetweenLayers": "26",
  "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
  "elk.spacing.componentComponent": "60",
};
const sizeOf = (n: GraphNode) => (n.data.big ? { width: BOX.bigW, height: BOX.bigH } : { width: BOX.w, height: BOX.h });

/**
 * Positions a graph with ELK. Graphs with groups become lanes (each a parent node holding its boxes);
 * others are laid out flat. Returns a new graph; the input is not changed.
 */
export async function layoutGraph(g: Graph): Promise<Graph> {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const known = (id: string) => byId.has(id);
  const edges = g.edges.filter((e) => known(e.source) && known(e.target)).map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] }));

  if (!g.groups?.length) {
    const out = await elk.layout({
      id: "root",
      layoutOptions: { ...base, "elk.direction": g.direction ?? "RIGHT" },
      children: g.nodes.map((n) => ({ id: n.id, ...sizeOf(n) })),
      edges,
    });
    const pos = new Map((out.children ?? []).map((c) => [c.id, { x: c.x ?? 0, y: c.y ?? 0 }]));
    return { ...g, nodes: g.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position })) };
  }

  const groups = g.groups.filter((gr) => gr.items.length);
  const out = await elk.layout({
    id: "root",
    layoutOptions: { ...base, "elk.direction": g.direction ?? "RIGHT", "elk.hierarchyHandling": "INCLUDE_CHILDREN" },
    children: groups.map((gr) => ({
      id: gr.id,
      layoutOptions: { "elk.padding": "[top=66,left=22,bottom=22,right=22]" },
      children: gr.items.filter(known).map((id) => ({ id, ...sizeOf(byId.get(id)!) })),
    })),
    edges,
  });
  const nodes: GraphNode[] = [];
  for (const c of out.children ?? []) {
    const gr = groups.find((x) => x.id === c.id)!;
    nodes.push({
      id: gr.id, type: "lane", position: { x: c.x ?? 0, y: c.y ?? 0 }, width: c.width, height: c.height,
      data: { variant: "branch", label: gr.title, sub: gr.note, info: { variant: "branch", title: gr.title, description: gr.note } },
    });
    for (const k of c.children ?? []) nodes.push({ ...byId.get(k.id)!, parentId: gr.id, position: { x: k.x ?? 0, y: k.y ?? 0 } });
  }
  return { ...g, nodes };
}

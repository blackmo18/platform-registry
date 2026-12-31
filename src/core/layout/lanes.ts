import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import type { Graph, GraphNode, Group, NodeData } from "../graph/types";
import { BOX, LANE_PADDING as PADDING } from "./sizes";

const elk = new ELK();

/** Size reserved for a line's label, so labels do not cover boxes or each other. */
const LABEL = { charW: 7.5, pad: 18, h: 24 };

const OPTIONS = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.hierarchyHandling": "INCLUDE_CHILDREN",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
  "elk.spacing.nodeNode": "60",
  "elk.spacing.edgeNode": "24",
  "elk.spacing.edgeEdge": "16",
  "elk.spacing.componentComponent": "60",
  "elk.layered.spacing.nodeNodeBetweenLayers": "120",
  // Long enough for a straight run into each box, so arrowheads never sit on a corner.
  "elk.layered.spacing.edgeNodeBetweenLayers": "32",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "16",
};

/** Room above a box's contents for its title (and, on a lane, its note). */
const elkPadding = ({ top, side }: typeof PADDING.lane) => `[top=${top},left=${side},bottom=${side},right=${side}]`;

/**
 * ELK leaves extra room inside a box on the side lines enter or leave by. Nothing is routed there (React
 * Flow draws the lines), so it is cut off: the same room left and right, with the contents staying put.
 */
function trim(at: ElkNode, sideOf: (id: string) => number): ElkNode {
  if (!at.children?.length) return at;
  const children = at.children.map((c) => trim(c, sideOf));
  const side = sideOf(at.id);
  const left = Math.min(...children.map((c) => c.x!));
  const right = Math.max(...children.map((c) => c.x! + c.width!));
  return { ...at, x: at.x! + left - side, width: right - left + side * 2, children: children.map((c) => ({ ...c, x: c.x! - left + side })) };
}

/** A platform's name is never shortened, so a long one takes a second line. */
const sizeOf = (n: GraphNode) => (n.data.big ? { width: BOX.bigW, height: BOX.bigH } : { width: BOX.w, height: BOX.h + (n.data.variant === "platform" && n.data.label.length > 20 ? 20 : 0) });

/** Lanes are parent nodes holding their boxes. ELK places both; React Flow draws the lines. */
export async function layoutLanes(g: Graph): Promise<Graph> {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const edges = g.edges.filter((e) => byId.has(e.source) && byId.has(e.target));
  const groups = g.groups!.filter((gr) => gr.items.length || g.groups!.some((x) => x.parent === gr.id));
  const grouped = new Set(groups.flatMap((gr) => gr.items));

  // A box whose cards open to the right goes in the last column, so their lines cross no other box.
  const opens = new Set(g.chain?.map((c) => c.parent));
  const last = (gr: Group) => gr.items.some((id) => opens.has(id));

  const toElk = (gr: Group): ElkNode => ({
    id: gr.id,
    layoutOptions: { "elk.padding": elkPadding(gr.parent ? PADDING.nested : PADDING.lane), ...(last(gr) ? { "elk.layered.layering.layerConstraint": "LAST" } : {}) },
    children: [
      ...groups.filter((x) => x.parent === gr.id).map(toElk),
      ...gr.items.filter((id) => byId.has(id)).map((id) => ({ id, ...sizeOf(byId.get(id)!), ...(opens.has(id) ? { layoutOptions: { "elk.layered.layering.layerConstraint": "LAST" } } : {}) })),
    ],
  });
  const input: ElkNode = {
    id: "root",
    layoutOptions: OPTIONS,
    // Boxes in no group sit loose beside the lanes (the service page boxes only its functions).
    children: [...groups.filter((gr) => !gr.parent).map(toElk), ...g.nodes.filter((n) => !grouped.has(n.id)).map((n) => ({ id: n.id, ...sizeOf(n) }))],
    edges: edges.map((e) => ({
      id: e.id,
      sources: [e.source],
      targets: [e.target],
      labels: [{ text: e.label ?? "", width: (e.label?.length ?? 0) * LABEL.charW + LABEL.pad, height: LABEL.h }],
    })),
  };
  const out: ElkNode = await elk.layout(input);

  const place = (at: ElkNode, parentId?: string): GraphNode[] => {
    const position = { x: at.x!, y: at.y! };
    const gr = groups.find((x) => x.id === at.id);
    if (!gr) return [{ ...byId.get(at.id)!, parentId, position }];
    // Lanes and the boxes inside them can be selected like a node.
    const holds = [...groups.filter((x) => x.parent === gr.id).map((x) => x.title), ...gr.items.map((id) => byId.get(id)!.data.label)];
    const data: NodeData = {
      variant: "branch", label: gr.title, sub: gr.note, nested: !!parentId, selectable: true, reach: gr.reach,
      info: { variant: "branch", tag: "Group", title: gr.title, description: gr.note, rows: [["Holds", holds.join(", ")]] },
    };
    // A box goes before what it holds: React Flow needs the parent first.
    return [{ id: gr.id, type: "lane", position, parentId, width: at.width, height: at.height, data }, ...(at.children ?? []).flatMap((c) => place(c, gr.id))];
  };
  const sideOf = (id: string) => (groups.find((x) => x.id === id)!.parent ? PADDING.nested : PADDING.lane).side;
  return { ...g, nodes: (out.children ?? []).flatMap((lane) => place(trim(lane, sideOf))) };
}

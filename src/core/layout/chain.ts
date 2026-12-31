import type { Chained, Graph, GraphNode } from "../graph/types";
import { rectOf } from "./sizes";

/** Between an opened card and what is behind it, and between two cards behind it. */
const GAP = { x: 120, y: 28 };
const sizeOf = (n: GraphNode) => ({ width: n.width ?? rectOf(n.position, n.data.big).width, height: n.height ?? rectOf(n.position, n.data.big).height });

/** The cards in front of a chained card, nearest first. */
export function wayTo(chain: readonly Chained[] | undefined, id: string): string[] {
  const parent = new Map(chain?.map((c) => [c.node.id, c.parent]));
  const up: string[] = [];
  for (let p = parent.get(id); p; p = parent.get(p)) up.push(p);
  return up;
}

/**
 * Draws what is behind the opened platform and service cards of a laid-out page, in columns to their right. The server
 * lays the page out with every card folded; this runs in the browser, so opening one needs no round trip. An opened
 * card stays level with the middle of what is behind it: what is below it, in its column or further right, moves
 * down to make room. A card inside a lane does the same there: the lane grows, and what is behind the card is drawn
 * past the lane. Pure: with no chain the same graph comes back.
 */
export function openChain(g: Graph, closed: ReadonlySet<string>): Graph {
  if (!g.chain?.length) return g;
  const kids = new Map<string, Chained[]>();
  for (const c of g.chain) kids.set(c.parent, [...(kids.get(c.parent) ?? []), c]);
  const shown = (id: string) => (closed.has(id) ? [] : (kids.get(id) ?? []));
  const tall = (n: GraphNode): number => Math.max(sizeOf(n).height, shown(n.id).reduce((h, c) => h + tall(c.node) + GAP.y, -GAP.y));
  const card = (n: GraphNode): GraphNode => (kids.has(n.id) ? { ...n, data: { ...n.data, count: kids.get(n.id)!.length, open: !closed.has(n.id) } } : n);

  let nodes = g.nodes.map(card);
  const edges = [...g.edges];
  const inChain = new Set(g.chain.map((c) => c.node.id));
  /** Where a node is on the page: a box in a lane is placed relative to it. */
  const onPage = (n: GraphNode) => {
    const lane = n.parentId && nodes.find((x) => x.id === n.parentId);
    return lane ? { x: lane.position.x + n.position.x, y: lane.position.y + n.position.y } : n.position;
  };
  const roots = nodes.filter((n) => kids.has(n.id) && !inChain.has(n.id) && shown(n.id).length).sort((a, b) => onPage(a).y - onPage(b).y).map((n) => n.id);
  // Make room first, top to bottom, so every card behind is placed against where the rest ends up.
  for (const id of roots) {
    const root = nodes.find((n) => n.id === id)!;
    const extra = tall(root) - sizeOf(root).height;
    if (!extra) continue;
    const lane = nodes.find((n) => n.id === root.parentId);
    const below = (n: GraphNode, of: GraphNode) => n.position.x + sizeOf(n).width > of.position.x && n.position.y + sizeOf(n).height > of.position.y + sizeOf(of).height;
    const down = (n: GraphNode, by: number): GraphNode => ({ ...n, position: { x: n.position.x, y: n.position.y + by } });
    nodes = nodes.map((n) => {
      if (n.id === id) return down(n, extra / 2);
      if (n.id === lane?.id) return { ...n, height: sizeOf(n).height + extra };
      if (n.parentId) return n.parentId === lane?.id && below(n, root) ? down(n, extra) : n;
      return below(n, lane ?? root) ? down(n, extra) : n;
    });
  }
  const laid = nodes.filter((n) => !n.parentId);
  const behind: GraphNode[] = [];
  const draw = (n: GraphNode, x: number, top: number) => {
    let y = top;
    for (const c of shown(n.id)) {
      const h = tall(c.node);
      const k = { ...card(c.node), position: { x, y: y + (h - sizeOf(c.node).height) / 2 } };
      behind.push(k);
      edges.push(c.edge);
      draw(k, x + sizeOf(k).width + GAP.x, y);
      y += h + GAP.y;
    }
  };
  for (const id of roots) {
    const root = nodes.find((n) => n.id === id)!;
    const height = tall(root);
    const at = onPage(root);
    const top = at.y + (sizeOf(root).height - height) / 2;
    // Past anything level with it further right, such as the functions of a library.
    const edge = Math.max(...laid.filter((n) => n.position.x + sizeOf(n).width > at.x && n.position.y < top + height && n.position.y + sizeOf(n).height > top).map((n) => n.position.x + sizeOf(n).width));
    draw(root, edge + GAP.x, top);
  }
  return { ...g, nodes: [...nodes, ...behind], edges };
}

import dagre from "@dagrejs/dagre";
import type { Graph, GraphEdge, GraphNode } from "../graph/types";
import { routeLines, type Point } from "./route";
import { BOX, LABEL, labelHeight, rectOf } from "./sizes";

export const CONTROLS_ROOM = 60;
const SPACING = { ranksep: 240, nodesep: 70, edgesep: 40 };

interface Item {
  id: string;
  width: number;
  height: number;
}
interface Link {
  source: string;
  target: string;
}

const sizeOf = (n: GraphNode): Item => ({ id: n.id, ...(n.data.big ? { width: BOX.bigW, height: BOX.bigH } : { width: BOX.w, height: BOX.h }) });

/** A plain dagre pass. Returns top-left positions (dagre reports centres). */
function place(items: Item[], links: Link[], direction: Graph["direction"]) {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: direction === "DOWN" ? "TB" : "LR", ...SPACING });
  g.setDefaultEdgeLabel(() => ({}));
  for (const i of items) g.setNode(i.id, { width: i.width, height: i.height });
  for (const l of links) g.setEdge(l.source, l.target);
  dagre.layout(g);
  return new Map<string, Point>(items.map((i) => [i.id, { x: g.node(i.id).x! - i.width / 2, y: g.node(i.id).y! - i.height / 2 }]));
}

/** How many steps each node sits below the top of the call chain. A line that closes a loop is ignored. */
function depths(ids: string[], links: Link[]) {
  const depth = new Map<string, number>();
  const open = new Set<string>();
  const visit = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    open.add(id);
    const above = links.filter((l) => l.target === id && !open.has(l.source)).map((l) => visit(l.source) + 1);
    open.delete(id);
    depth.set(id, Math.max(0, ...above));
    return depth.get(id)!;
  };
  ids.forEach(visit);
  return depth;
}

/**
 * The landing page layout.
 *
 * PREFERRED LAYOUT, keep it: rows from top to bottom, with every client app on the top row, each
 * platform below whatever uses it, and libraries on the bottom row. Lines are right angles, routed by
 * `routeLines`. See "Landing page diagram" in AGENTS.md before changing this.
 */
const TOP = "\u0000top";

function layoutRouted(g: Graph, edges: GraphEdge[]): Graph {
  const variant = new Map(g.nodes.map((n) => [n.id, n.data.variant]));
  const hasClients = g.nodes.some((n) => n.data.variant === "client");
  // The top row is for client apps only: when there are any, everything else starts one row lower.
  const depth = new Map([...depths(g.nodes.map((n) => n.id), edges)].map(([id, n]) => [id, hasClients && variant.get(id) !== "client" ? n + 1 : n]));
  const bottom = Math.max(0, ...depth.values());
  const rowsSpanned = (e: GraphEdge) => {
    if (variant.get(e.source) === "client") return depth.get(e.target)!;
    if (variant.get(e.target) === "library") return bottom - depth.get(e.source)!;
    return 1;
  };

  const d = new dagre.graphlib.Graph();
  d.setGraph({ rankdir: "TB", ranksep: 140, nodesep: 70, edgesep: 40 });
  d.setDefaultEdgeLabel(() => ({}));
  const sizes = g.nodes.map(sizeOf);
  for (const s of sizes) d.setNode(s.id, { width: s.width, height: s.height });
  for (const e of edges) d.setEdge(e.source, e.target, { width: LABEL.w, height: labelHeight(e.label ?? ""), labelpos: "c", minlen: Math.max(1, rowsSpanned(e)) });
  // An unseen anchor above the top row holds every box at its row, even one nothing points at.
  d.setNode(TOP, { width: 1, height: 1 });
  for (const n of g.nodes) d.setEdge(TOP, n.id, { minlen: depth.get(n.id)! + 1, weight: 0 });
  dagre.layout(d);

  const nodes = g.nodes.map((n, i) => ({ ...n, position: { x: d.node(n.id).x! - sizes[i].width / 2, y: d.node(n.id).y! - sizes[i].height / 2 } }));
  const rects = new Map(nodes.map((n) => [n.id, rectOf(n.position, n.data.big)]));
  const routes = routeLines(rects, edges);
  const boxes = [...rects.values()];
  const xs = boxes.flatMap((r) => [r.x, r.x + r.width]).concat(routes.flatMap((r) => [r.label.x - LABEL.w / 2, r.label.x + LABEL.w / 2, ...r.points.map((p) => p.x)]));
  const ys = boxes.flatMap((r) => [r.y, r.y + r.height]).concat(routes.flatMap((r) => r.points.map((p) => p.y)));
  const bounds = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  // Extra room on the left keeps the zoom buttons off the drawing.
  const framed = { ...bounds, x: bounds.x - CONTROLS_ROOM, width: bounds.width + CONTROLS_ROOM };
  return { ...g, bounds: framed, nodes, edges: edges.map((e, i) => ({ ...e, route: routes[i] })) };
}

/** Positions a graph without lanes using dagre. Returns a new graph; the input is not changed. */
export function layoutFlat(g: Graph): Graph {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const edges = g.edges.filter((e) => byId.has(e.source) && byId.has(e.target));
  if (g.routed) return layoutRouted(g, edges);
  const pos = place(g.nodes.map(sizeOf), edges, g.direction);
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, position: pos.get(n.id)! })) };
}

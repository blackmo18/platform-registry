import dagre from "@dagrejs/dagre";
import { nodeId } from "../graph/ids";
import type { Graph, GraphEdge, GraphNode, NodeData } from "../graph/types";
import type { Point } from "./route";
import { BOX } from "./sizes";

export const CONTROLS_ROOM = 60;
const SPACING = { ranksep: 240, nodesep: 70, edgesep: 40 };
const BAND = { head: 72, padX: 36, padBottom: 28, colGap: 56, rowGap: 72, bandGap: 68 };

interface Item {
  id: string;
  width: number;
  height: number;
}
interface Link {
  source: string;
  target: string;
}

/** A platform opened up to its services: room for its heading, and the gaps between the boxes in it. */
const OPEN = { head: 64, pad: 22, colGap: 44, rowGap: 56, perRow: 3 };

const sizeOf = (n: GraphNode): Item => ({ id: n.id, ...(n.width && n.height ? { width: n.width, height: n.height } : n.data.big ? { width: BOX.bigW, height: BOX.bigH } : { width: BOX.w, height: BOX.h }) });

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

/** Places the boxes inside an opened platform, callers above what they call, and sizes it to hold them. */
function layoutOpen(platform: GraphNode, kids: GraphNode[], edges: GraphEdge[]): { platform: GraphNode; kids: GraphNode[] } {
  const ids = new Set(kids.map((n) => n.id));
  const depth = depths(kids.map((n) => n.id), edges.filter((e) => ids.has(e.source) && ids.has(e.target)));
  const rows: GraphNode[][] = [];
  for (const d of [...new Set(depth.values())].sort((a, b) => a - b)) {
    const level = kids.filter((n) => depth.get(n.id) === d);
    for (let i = 0; i < level.length; i += OPEN.perRow) rows.push(level.slice(i, i + OPEN.perRow));
  }
  const rowWidth = (row: GraphNode[]) => row.length * BOX.w + (row.length - 1) * OPEN.colGap;
  const width = Math.max(BOX.bigW, ...rows.map(rowWidth).map((w) => w + OPEN.pad * 2));
  const placed = rows.flatMap((row, r) =>
    row.map((n, i) => ({ ...n, position: { x: (width - rowWidth(row)) / 2 + i * (BOX.w + OPEN.colGap), y: OPEN.head + r * (BOX.h + OPEN.rowGap) } })));
  const height = OPEN.head + Math.max(0, rows.length * (BOX.h + OPEN.rowGap) - OPEN.rowGap) + OPEN.pad;
  return { platform: { ...platform, width, height }, kids: placed };
}

/**
 * The landing page layout: three horizontal architectural bands (Clients, Platforms, Shared libraries)
 * of equal width, with platforms arranged in compact topological rows and clients/libraries aligned
 * above/below the platforms they connect to. A filtered page opens platforms up to their services: a platform is
 * then a box around them, and a line between two services counts as one between their platforms.
 */
function layoutRouted(g: Graph, edges: GraphEdge[]): Graph {
  const clients = g.nodes.filter((n) => n.data.variant === "client");
  const kidsOf = new Map<string, GraphNode[]>();
  const platforms = g.nodes.filter((n) => n.data.variant === "platform").map((p) => {
    const inside = g.nodes.filter((n) => n.parentId === p.id);
    if (p.type !== "lane") return p;
    const open = layoutOpen(p, inside, edges);
    kidsOf.set(p.id, open.kids);
    return open.platform;
  });
  const owner = new Map([...kidsOf].flatMap(([p, kids]) => kids.map((n) => [n.id, p] as const)));
  const top = (id: string) => owner.get(id) ?? id;
  const libraries = g.nodes.filter((n) => n.data.variant === "library");
  const others = g.nodes.filter((n) => !n.parentId && !["client", "platform", "library"].includes(n.data.variant));

  // Order platforms topologically by dependency depth (callers before callees), then split into
  // compact rows (max 4 per row; 2 balanced rows when platforms call each other) so the band stays wide
  // and readable instead of stretching into a tall diagonal staircase.
  const platformIds = new Set(platforms.map((n) => n.id));
  const pEdges = edges.map((e) => ({ source: top(e.source), target: top(e.target) })).filter((e) => e.source !== e.target && platformIds.has(e.source) && platformIds.has(e.target));
  const pDepth = depths(platforms.map((n) => n.id), pEdges);
  const outCount = new Map(platforms.map((n) => [n.id, pEdges.filter((e) => e.source === n.id).length]));
  const orderedPlatforms = [...platforms].sort(
    (a, b) => (pDepth.get(a.id)! - pDepth.get(b.id)!) || (outCount.get(b.id)! - outCount.get(a.id)!) || a.data.label.localeCompare(b.data.label),
  );
  const hasChain = pEdges.length > 0 && orderedPlatforms.length > 2;
  const rowCount = hasChain ? Math.max(2, Math.ceil(orderedPlatforms.length / 4)) : Math.max(1, Math.ceil(orderedPlatforms.length / 4));
  const perRow = Math.ceil(orderedPlatforms.length / rowCount);
  const platformRows: GraphNode[][] = [];
  for (let i = 0; i < orderedPlatforms.length; i += perRow) platformRows.push(orderedPlatforms.slice(i, i + perRow));
  if (others.length) platformRows.push(others);
  const rowOf = new Map(platformRows.flatMap((row, i) => row.map((n) => [n.id, i] as const)));
  const indexOf = new Map(orderedPlatforms.map((n, i) => [n.id, i]));
  const besideOf = (e: GraphEdge) => owner.has(e.source) && owner.has(e.target) && top(e.source) !== top(e.target) && rowOf.get(top(e.source)) === rowOf.get(top(e.target));
  // A box linked to the platform on its right goes to the right end of its row, and likewise on the left, so the
  // line does not pass behind its neighbours and look as if it started or ended there.
  const pull = new Map<string, number>();
  for (const e of edges.filter(besideOf)) {
    const way = Math.sign(indexOf.get(top(e.target))! - indexOf.get(top(e.source))!);
    pull.set(e.source, (pull.get(e.source) ?? 0) + way);
    pull.set(e.target, (pull.get(e.target) ?? 0) - way);
  }
  for (const [p, kids] of kidsOf) {
    const spots = kids.map((n) => n.position);
    kidsOf.set(p, [...new Set(spots.map((s) => s.y))].flatMap((y) => {
      const xs = spots.filter((s) => s.y === y);
      return kids.filter((n) => n.position.y === y).sort((a, b) => (pull.get(a.id) ?? 0) - (pull.get(b.id) ?? 0)).map((n, i) => ({ ...n, position: xs[i] }));
    }));
  }
  /** Whether another box of its platform stands between this one and that side of the platform. */
  const blocked = (id: string, side: "left" | "right") => {
    const kids = kidsOf.get(top(id))!;
    const at = kids.find((n) => n.id === id)!.position;
    return kids.some((n) => n.position.y === at.y && (side === "left" ? n.position.x < at.x : n.position.x > at.x));
  };

  const rowWidth = (row: GraphNode[]) => row.reduce((w, n) => w + sizeOf(n).width, 0) + Math.max(0, row.length - 1) * BAND.colGap;
  const rowHeight = (row: GraphNode[]) => Math.max(0, ...row.map((n) => sizeOf(n).height));

  // Compute platform centers first so clients and libraries can align above/below what they connect to.
  const prelimRows = [clients, ...platformRows, libraries].filter((r) => r.length > 0);
  const bandWidth = Math.max(360, ...prelimRows.map(rowWidth)) + BAND.padX * 2;
  const platformCenterX = new Map<string, number>();
  for (const row of platformRows) {
    let x = (bandWidth - rowWidth(row)) / 2;
    for (const n of row) {
      const w = sizeOf(n).width;
      platformCenterX.set(n.id, x + w / 2);
      x += w + BAND.colGap;
    }
  }
  const avgTargetX = (id: string, dir: "out" | "in") => {
    const xs = edges
      .filter((e) => (dir === "out" ? e.source === id : e.target === id))
      .map((e) => platformCenterX.get(top(dir === "out" ? e.target : e.source)))
      .filter((v): v is number => v !== undefined);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.POSITIVE_INFINITY;
  };
  const orderedClients = [...clients].sort((a, b) => avgTargetX(a.id, "out") - avgTargetX(b.id, "out") || a.data.label.localeCompare(b.data.label));
  const orderedLibraries = [...libraries].sort((a, b) => avgTargetX(a.id, "in") - avgTargetX(b.id, "in") || a.data.label.localeCompare(b.data.label));

  type BandSpec = { id: string; title: string; note: string; rows: GraphNode[][] };
  const bands: BandSpec[] = [
    ...(orderedClients.length ? [{ id: nodeId.group("clients"), title: "Clients", note: "Apps and portals calling the platforms", rows: [orderedClients] }] : []),
    ...(platformRows.length ? [{ id: nodeId.group("platforms"), title: "Platforms", note: "Domain and core platforms, ordered by dependency flow", rows: platformRows }] : []),
    ...(orderedLibraries.length ? [{ id: nodeId.group("libraries"), title: "Shared libraries", note: "Code shared across platforms", rows: [orderedLibraries] }] : []),
  ];

  const nodes: GraphNode[] = [];
  const absPos = new Map<string, Point>();
  let bandY = 0;
  for (const b of bands) {
    let innerY = BAND.head;
    const placed: GraphNode[] = [];
    for (const row of b.rows) {
      const rh = rowHeight(row);
      let x = (bandWidth - rowWidth(row)) / 2;
      for (const n of row) {
        const { width, height } = sizeOf(n);
        const y = innerY + (rh - height) / 2;
        placed.push({ ...n, parentId: b.id, position: { x, y } });
        absPos.set(n.id, { x, y: bandY + y });
        for (const kid of kidsOf.get(n.id) ?? []) {
          placed.push(kid);
          absPos.set(kid.id, { x: x + kid.position.x, y: bandY + y + kid.position.y });
        }
        x += width + BAND.colGap;
      }
      innerY += rh + BAND.rowGap;
    }
    const height = innerY - BAND.rowGap + BAND.padBottom;
    const holds = placed.filter((n) => n.parentId === b.id).map((n) => n.data.label);
    const data: NodeData = {
      variant: "branch", label: b.title, sub: b.note, selectable: true,
      info: { variant: "branch", tag: "Tier", title: b.title, description: b.note, rows: [["Holds", holds.join(", ")]] },
    };
    // Lane goes before its children: React Flow needs the parent first.
    nodes.push({ id: b.id, type: "lane", position: { x: 0, y: bandY }, width: bandWidth, height, data }, ...placed);
    bandY += height + BAND.bandGap;
  }

  const totalHeight = Math.max(0, bandY - BAND.bandGap);
  const framed = { x: -CONTROLS_ROOM, y: 0, width: bandWidth + CONTROLS_ROOM, height: totalHeight };
  // Cross-row links flow downward (bottom → top); same-row links flow horizontally (side → side).
  const routedEdges = edges.map((e) => {
    const s = absPos.get(e.source);
    const t = absPos.get(e.target);
    if (!s || !t) return e;
    // Between two opened platforms side by side, a line leaves and enters at the sides, whatever row its boxes are on.
    // One with a neighbour in the way uses its bottom or top instead.
    if (besideOf(e)) {
      const [out, into] = s.x <= t.x ? (["right", "left"] as const) : (["left", "right"] as const);
      return { ...e, sourceHandle: blocked(e.source, out) ? "sb" : `s${out[0]}`, targetHandle: blocked(e.target, into) ? "tt" : `t${into[0]}` };
    }
    if (s.y < t.y) return { ...e, sourceHandle: "sb", targetHandle: "tt" };
    return s.x <= t.x ? { ...e, sourceHandle: "sr", targetHandle: "tl" } : { ...e, sourceHandle: "sl", targetHandle: "tr" };
  });
  return { ...g, bounds: framed, nodes, edges: routedEdges };
}

/** Positions a graph without lanes using dagre. Returns a new graph; the input is not changed. */
export function layoutFlat(g: Graph): Graph {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const edges = g.edges.filter((e) => byId.has(e.source) && byId.has(e.target));
  if (g.routed) return layoutRouted(g, edges);
  const pos = place(g.nodes.map(sizeOf), edges, g.direction);
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, position: pos.get(n.id)! })) };
}

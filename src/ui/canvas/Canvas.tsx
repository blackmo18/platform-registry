"use client";
import { Background, ControlButton, Controls, getViewportForBounds, ReactFlow, useNodesState, type FitViewOptions, type Node, type ReactFlowInstance } from "@xyflow/react";

type Padding = NonNullable<FitViewOptions["padding"]>;
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Graph, GraphNode, NodeData } from "@/core/graph/types";
import { pushApart } from "@/core/layout/collide";
import { placeLabels, type Side } from "@/core/layout/labels";
import type { Pins } from "@/core/layout/pins";
import type { Point, Rect } from "@/core/layout/route";
import { BOX, LANE_PADDING } from "@/core/layout/sizes";
import { SIZE as LAID } from "@/core/layout/tree";
import { EdgeMarkers, edgeTypes, type FlowEdge } from "./edge";
import { nodeTypes } from "./nodes";
import { useHighlight } from "../state/highlight";

interface Props {
  graph: Graph;
  /** Which page the graph is of. A new one is fitted to the view; the same page with a new graph (a fold) is not. */
  scene: string;
  /** Bumped by Re-arrange: boxes glide back to their laid-out places. */
  resetNonce: number;
  /** `fold` is set when the click was on a branch's fold button rather than on its body. */
  onNode: (node: GraphNode, fold: boolean) => void;
  onPane: () => void;
  /** Space kept free around the diagram when fitting it, e.g. room for the details box on the right. */
  fitPadding: Padding;
  /** Routed graphs only: show every line label. Off, a label shows when its line is lit. */
  showLabels: boolean;
  /** Locked: boxes cannot be dragged, and the diagram is not panned by dragging the background (middle button still pans). */
  locked: boolean;
  onLock: () => void;
  /** Called once when a drag ends, with where every box is now (not while it is being dragged). */
  onMoved?: (pins: Pins) => void;
}

type FlowNode = Node<NodeData>;

const MIN_ZOOM = 0.2;

/** Fits the diagram in view. React Flow's own fit counts boxes only, so a routed drawing uses its bounds. */
function fit(flow: ReactFlowInstance<FlowNode, FlowEdge>, el: HTMLElement | null, graph: Graph, padding: Padding, duration = 0) {
  if (!graph.bounds || !el) return void flow.fitView({ padding, maxZoom: 1, duration });
  void flow.setViewport(getViewportForBounds(graph.bounds, el.clientWidth, el.clientHeight, MIN_ZOOM, 1, padding), { duration });
}

/** Slides the view just enough to show cards that were folded away, at the same zoom, clear of the details box. */
function reveal(flow: ReactFlowInstance<FlowNode, FlowEdge>, el: HTMLElement, cards: GraphNode[], nodes: GraphNode[], padding: Padding) {
  const { x, y, zoom } = flow.getViewport();
  const room = (side: "top" | "right" | "bottom" | "left") => (typeof padding === "object" ? parseFloat(String(padding[side] ?? 0)) : 0);
  const slide = (from: number, to: number, low: number, high: number) => (from < low || to - from > high - low ? low - from : to > high ? high - to : 0);
  // A card in a lane is placed relative to it.
  const lanes = new Map(nodes.map((n) => [n.id, n.position]));
  const at = cards.map((n) => ({ x: n.position.x + (lanes.get(n.parentId ?? "")?.x ?? 0), y: n.position.y + (lanes.get(n.parentId ?? "")?.y ?? 0) }));
  const xs = at.map((p) => p.x * zoom + x);
  const ys = at.map((p) => p.y * zoom + y);
  const dx = slide(Math.min(...xs), Math.max(...xs) + LAID.call * zoom, room("left"), el.clientWidth - room("right"));
  const dy = slide(Math.min(...ys), Math.max(...ys) + LAID.useH * zoom, room("top"), el.clientHeight - room("bottom"));
  if (dx || dy) void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 400 });
}

const round = (n: number) => Math.round(n * 10) / 10;
/** A lane's size as React Flow holds it: measured once drawn, which includes growth from a child pushing its edge. */
const sizeOf = (n: FlowNode) => ({ w: n.measured?.width ?? n.width ?? Number(n.style?.width), h: n.measured?.height ?? n.height ?? Number(n.style?.height) });

/** Where every box is now, as pins: relative to its parent, with a size for lanes. */
function snapshotOf(nodes: FlowNode[]): Pins {
  return Object.fromEntries(
    nodes.map((n) => {
      const { w, h } = sizeOf(n);
      return [n.id, { x: round(n.position.x), y: round(n.position.y), ...(n.type === "lane" && w > 0 && h > 0 ? { w: round(w), h: round(h) } : {}), ...(n.parentId ? { parent: n.parentId } : {}) }];
    }),
  );
}

/** True when the graph puts every box where React Flow already has it, so nothing needs to move. */
function samePlaces(current: FlowNode[], graph: Graph) {
  if (current.length !== graph.nodes.length) return false;
  const now = new Map(current.map((n) => [n.id, n]));
  return graph.nodes.every((g) => {
    const n = now.get(g.id);
    if (!n || n.parentId !== g.parentId || Math.abs(n.position.x - g.position.x) > 0.5 || Math.abs(n.position.y - g.position.y) > 0.5) return false;
    if (g.type !== "lane") return true;
    const { w, h } = sizeOf(n);
    return Math.abs(w - (g.width ?? w)) <= 1 && Math.abs(h - (g.height ?? h)) <= 1;
  });
}

/** Where the boxes beside a dropped one (same lane, or the top level) end up once none covers another; only those that move. */
function clearAround(node: FlowNode, nodes: FlowNode[], began: Point | null): Map<string, Point> {
  const rect = (n: FlowNode): Rect => ({ ...n.position, width: sizeOf(n).w || BOX.w, height: sizeOf(n).h || BOX.h });
  const lane = node.parentId ? nodes.find((n) => n.id === node.parentId) : undefined;
  const pad = lane?.parentId ? LANE_PADDING.nested : LANE_PADDING.lane;
  const area = lane && { x: pad.side, y: pad.top, width: sizeOf(lane).w - pad.side * 2, height: sizeOf(lane).h - pad.top - pad.side };
  return pushApart(new Map(nodes.filter((n) => n.parentId === node.parentId).map((n) => [n.id, rect(n)])), node.id, area, began);
}

const toNode = (n: GraphNode, className = ""): FlowNode => {
  const inside = n.parentId ? { parentId: n.parentId, extent: "parent" as const, expandParent: true } : {};
  return n.type === "lane"
    ? { id: n.id, type: "lane", position: n.position, data: n.data, style: { width: n.width, height: n.height, ...(n.data.titleLines ? { "--title-lines": n.data.titleLines } : {}) } as CSSProperties, className: `${className}${n.data.titleLines ? " fixed" : ""}`.trim(), zIndex: 0, dragHandle: ".lh, .ln, .lane", selectable: false, ...inside }
    : { id: n.id, type: "box", position: n.position, data: n.data, zIndex: 10, ...inside, ...(n.height ? { style: { height: n.height, ...(n.data.titleLines ? { "--title-lines": n.data.titleLines } : {}) } as CSSProperties, className: `${className} fixed`.trim() } : { className }) };
};

function toEdges(g: Graph, showLabels: boolean, lit: ReadonlySet<string> | null, labelAt: ReadonlyMap<string, Point> | null): FlowEdge[] {
  const down = g.direction === "DOWN";
  return g.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? (down ? "sb" : "sr"),
    targetHandle: e.targetHandle ?? (down ? "tt" : "tl"),
    type: "flow",
    animated: e.animated,
    zIndex: lit?.has(e.id) ? 1000 : 5,
    data: { label: e.label, quiet: g.routed ? !showLabels : e.quiet, variant: e.variant, arrow: e.arrow, route: e.route, flow: e.flow, labelAt: labelAt?.get(e.id) },
  }));
}

const SIDES: Record<string, Side> = { t: "top", r: "right", b: "bottom", l: "left" };
/** A lane's heading, which labels keep off when they can. */
const LANE_TITLE = { x: 14, y: 12, width: 340, height: 46 };

/**
 * Routed graphs only: where each label on screen sits, clear of the boxes where they are now. It runs on every
 * step of a drag, so labels that aren't shown are never placed.
 */
function labelSpots(g: Graph, nodes: FlowNode[], shows: (edge: string) => boolean): Map<string, Point> {
  const at = new Map(nodes.map((n) => [n.id, n]));
  const rects = new Map<string, Rect>();
  const titles: Rect[] = [];
  for (const n of nodes) {
    const place = { ...n.position };
    for (let p = n.parentId ? at.get(n.parentId) : undefined; p; p = p.parentId ? at.get(p.parentId) : undefined) {
      place.x += p.position.x;
      place.y += p.position.y;
    }
    if (n.type === "lane") titles.push({ ...LANE_TITLE, x: place.x + LANE_TITLE.x, y: place.y + LANE_TITLE.y });
    else rects.set(n.id, { ...place, width: n.measured?.width ?? BOX.w, height: n.measured?.height ?? BOX.h });
  }
  const lines = g.edges.flatMap((e) => {
    const source = rects.get(e.source);
    const target = rects.get(e.target);
    return e.label && shows(e.id) && source && target ? [{ id: e.id, label: e.label, source, target, from: SIDES[e.sourceHandle?.[1] ?? "b"], to: SIDES[e.targetHandle?.[1] ?? "t"] }] : [];
  });
  const lanes = nodes.filter((n) => n.type === "lane" && !n.parentId);
  const within = lanes.length ? { left: Math.min(...lanes.map((n) => n.position.x)), right: Math.max(...lanes.map((n) => n.position.x + sizeOf(n).w)) } : undefined;
  return placeLabels(lines, { boxes: [...rects.values()], titles, within });
}

/**
 * The diagram. Nodes are React Flow state so they can be dragged; when the graph changes (a branch
 * folds) or Re-arrange is pressed, existing boxes glide to their new places and only new ones fade in.
 */
export function Canvas({ graph, scene, resetNonce, onNode, onPane, fitPadding, showLabels, locked, onLock, onMoved }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState(graph.nodes.map((n) => toNode(n)));
  const lit = useHighlight((s) => s.lit);
  // Worked out while drawing, from where the boxes are: nothing is stored, also during a drag.
  // With every label on, hovering lights lines but moves no label.
  const only = showLabels ? null : lit;
  const labelAt = useMemo(() => (graph.routed && (showLabels || only) ? labelSpots(graph, nodes, (id) => showLabels || !!only?.has(id)) : null), [graph, nodes, showLabels, only]);
  const edges = toEdges(graph, showLabels, lit, labelAt);
  const rf = useRef<ReactFlowInstance<FlowNode, FlowEdge> | null>(null);
  const shown = useRef({ graph, resetNonce, scene });
  const wrapper = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState(false);
  const began = useRef<Point | null>(null);
  const glide = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(glide.current), []);

  const drop = (dropped: FlowNode) => {
    const now = rf.current?.getNodes() ?? [];
    const places = clearAround(now.find((n) => n.id === dropped.id) ?? dropped, now, began.current);
    if (!places.size) return onMoved?.(snapshotOf(now));
    const cleared = now.map((n) => (places.has(n.id) ? { ...n, position: places.get(n.id)! } : n));
    setMoving(true);
    clearTimeout(glide.current);
    glide.current = setTimeout(() => setMoving(false), 420);
    setNodes(cleared);
    onMoved?.(snapshotOf(cleared));
  };

  useEffect(() => {
    const before = shown.current;
    if (before.graph === graph && before.resetNonce === resetNonce && before.scene === scene) return;
    shown.current = { graph, resetNonce, scene };
    // Another page (a platform filter swapped it in): it is fitted to the view, and nothing is revealed.
    const moved = before.scene !== scene;
    // A graph that only confirms where the boxes were dropped (a saved or kept layout) changes nothing on screen.
    const same = samePlaces(rf.current?.getNodes() ?? [], graph);
    if (!same) {
      setMoving(true);
      setNodes((current) => {
        const had = new Set(current.map((n) => n.id));
        return graph.nodes.map((n) => toNode(n, had.has(n.id) ? "" : "enter"));
      });
    }
    // Opened from a platform or service card: the card and what is behind it.
    const had = new Set(before.graph.nodes.map((n) => n.id));
    // The Process, Entry and Dependencies folders are left where they are.
    const wasFolded = new Set(before.graph.nodes.filter((n) => n.data.open === false && !n.data.branch).map((n) => n.id));
    const toggled = graph.nodes.filter((n) => n.data.open && wasFolded.has(n.id));
    const opened = [...toggled, ...graph.nodes.filter((n) => !n.parentId && !had.has(n.id))];
    if (!moved && rf.current && wrapper.current && toggled.length && opened.length > toggled.length) reveal(rf.current, wrapper.current, opened, graph.nodes, fitPadding);
    // Fit once React Flow holds the new positions: fitting now would frame the boxes where they were dragged to.
    const frame = moved || before.resetNonce !== resetNonce ? requestAnimationFrame(() => rf.current && fit(rf.current, wrapper.current, graph, fitPadding, 400)) : 0;
    const t = same ? 0 : setTimeout(() => setMoving(false), 420);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(frame);
    };
  }, [graph, scene, resetNonce, setNodes, fitPadding]);

  return (
    <>
      <EdgeMarkers />
      <ReactFlow
        className={`${moving ? "moving " : ""}${locked ? "locked" : ""}`.trim() || undefined}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        ref={wrapper}
        fitView={!graph.bounds}
        fitViewOptions={{ padding: fitPadding, maxZoom: 1 }}
        minZoom={MIN_ZOOM}
        maxZoom={1.6}
        nodesConnectable={false}
        nodesDraggable={!locked}
        panOnDrag={locked ? [1] : true}
        zIndexMode="manual"
        onInit={(i) => {
          rf.current = i;
          if (graph.bounds) fit(i, wrapper.current, graph, fitPadding);
        }}
        onNodeClick={(event, n) => {
          const g = graph.nodes.find((x) => x.id === n.id);
          if (g && (g.type !== "lane" || g.data.selectable)) onNode(g, !!(event.target as Element).closest(".cnt"));
        }}
        onNodeDragStart={(_, n) => {
          began.current = { ...n.position };
        }}
        onNodeDragStop={(_, n) => drop(n)}
        onPaneClick={onPane}
        proOptions={{ hideAttribution: false }}
      >
        <Background gap={22} size={1.4} color="var(--dot)" />
        <Controls showInteractive={false} onFitView={() => rf.current && fit(rf.current, wrapper.current, graph, fitPadding, 200)} fitViewOptions={{ padding: fitPadding, maxZoom: 1 }}>
          <ControlButton className={locked ? "lk on" : "lk"} onClick={onLock} aria-pressed={locked} title={locked ? "Unlock the diagram: boxes can be moved again" : "Lock the diagram: stops boxes and the diagram moving by accident"}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d={locked ? "M4.5 7V5a3.5 3.5 0 0 1 7 0v2 M3.5 7h9v7h-9z" : "M4.5 7V5a3.5 3.5 0 0 1 6.9-.9 M3.5 7h9v7h-9z"} />
            </svg>
          </ControlButton>
        </Controls>
      </ReactFlow>
    </>
  );
}

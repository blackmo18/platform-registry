"use client";
import { Background, Controls, getViewportForBounds, ReactFlow, useNodesState, type FitViewOptions, type Node, type ReactFlowInstance } from "@xyflow/react";

type Padding = NonNullable<FitViewOptions["padding"]>;
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Graph, GraphNode, NodeData } from "@/core/graph/types";
import { headingRect, placeLabels, type Curve } from "@/core/layout/labels";
import type { Pins } from "@/core/layout/pins";
import type { Point, Rect } from "@/core/layout/route";
import { BOX } from "@/core/layout/sizes";
import { EdgeMarkers, edgeTypes, type FlowEdge } from "./edge";
import { nodeTypes } from "./nodes";
import { useHighlight } from "../state/highlight";

interface Props {
  graph: Graph;
  /** Bumped by Re-arrange: boxes glide back to their laid-out places. */
  resetNonce: number;
  /** `fold` is set when the click was on a branch's fold button rather than on its body. */
  onNode: (node: GraphNode, fold: boolean) => void;
  onPane: () => void;
  /** Space kept free around the diagram when fitting it, e.g. room for the details box on the right. */
  fitPadding: Padding;
  /** Routed graphs only: show every line label. Off, a label shows when its line is lit. */
  showLabels: boolean;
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

const toNode = (n: GraphNode, className = ""): FlowNode => {
  const inside = n.parentId ? { parentId: n.parentId, extent: "parent" as const, expandParent: true } : {};
  return n.type === "lane"
    ? { id: n.id, type: "lane", position: n.position, data: n.data, style: { width: n.width, height: n.height, ...(n.data.titleLines ? { "--title-lines": n.data.titleLines } : {}) } as CSSProperties, className: `${className}${n.data.titleLines ? " fixed" : ""}`.trim(), zIndex: 0, dragHandle: ".lh, .ln, .lane", selectable: false, ...inside }
    : { id: n.id, type: "box", position: n.position, data: n.data, zIndex: 10, ...inside, ...(n.height ? { style: { height: n.height, ...(n.data.titleLines ? { "--title-lines": n.data.titleLines } : {}) } as CSSProperties, className: `${className} fixed`.trim() } : { className }) };
};

/**
 * Routed graphs only: a free spot for each label on screen, for where the boxes are now (so also during a drag).
 * It runs on every step of a drag, so labels that aren't shown are never placed.
 */
function labelSpots(g: Graph, nodes: FlowNode[], shows: (edge: string) => boolean): Map<string, Point> {
  const labelled = g.routed ? g.edges.filter((e) => e.label && shows(e.id)) : [];
  if (!labelled.length) return new Map();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const rect = (n: FlowNode): Rect => {
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    const { w, h } = sizeOf(n);
    return { x: n.position.x + (parent?.position.x ?? 0), y: n.position.y + (parent?.position.y ?? 0), width: w || (n.data.big ? BOX.bigW : BOX.w), height: h || (n.data.big ? BOX.bigH : BOX.h) };
  };
  const drawn = labelled.filter((e) => byId.has(e.source) && byId.has(e.target));
  const curves = drawn.map((e): Curve => ({ source: rect(byId.get(e.source)!), target: rect(byId.get(e.target)!), side: e.sourceHandle === "sr" ? "right" : e.sourceHandle === "sl" ? "left" : "down", label: e.label! }));
  const all = nodes.map(rect);
  const x = Math.min(...all.map((r) => r.x));
  const y = Math.min(...all.map((r) => r.y));
  const frame = { x, y, width: Math.max(...all.map((r) => r.x + r.width)) - x, height: Math.max(...all.map((r) => r.y + r.height)) - y };
  const at = placeLabels(curves, nodes.map((n) => (n.type === "lane" ? headingRect(rect(n), n.data.label, n.data.sub) : rect(n))), frame);
  return new Map(drawn.map((e, i) => [e.id, at[i]]));
}

function toEdges(g: Graph, showLabels: boolean, lit: ReadonlySet<string> | null, spots: Map<string, Point>): FlowEdge[] {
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
    data: { label: e.label, quiet: g.routed ? !showLabels : e.quiet, variant: e.variant, arrow: e.arrow, route: e.route, labelAt: spots.get(e.id), flow: e.flow },
  }));
}

/**
 * The diagram. Nodes are React Flow state so they can be dragged; when the graph changes (a branch
 * folds) or Re-arrange is pressed, existing boxes glide to their new places and only new ones fade in.
 */
export function Canvas({ graph, resetNonce, onNode, onPane, fitPadding, showLabels, onMoved }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState(graph.nodes.map((n) => toNode(n)));
  const lit = useHighlight((s) => s.lit);
  // With every label on, hovering lights lines but moves no label.
  const only = showLabels ? null : lit;
  const spots = useMemo(() => labelSpots(graph, nodes, (id) => showLabels || !!only?.has(id)), [graph, nodes, showLabels, only]);
  const edges = toEdges(graph, showLabels, lit, spots);
  const rf = useRef<ReactFlowInstance<FlowNode, FlowEdge> | null>(null);
  const shown = useRef({ graph, resetNonce });
  const wrapper = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    const before = shown.current;
    if (before.graph === graph && before.resetNonce === resetNonce) return;
    shown.current = { graph, resetNonce };
    // A graph that only confirms where the boxes were dropped (a saved or kept layout) changes nothing on screen.
    const same = samePlaces(rf.current?.getNodes() ?? [], graph);
    if (!same) {
      setMoving(true);
      setNodes((current) => {
        const had = new Set(current.map((n) => n.id));
        return graph.nodes.map((n) => toNode(n, had.has(n.id) ? "" : "enter"));
      });
    }
    // Fit once React Flow holds the new positions: fitting now would frame the boxes where they were dragged to.
    const frame = before.resetNonce !== resetNonce ? requestAnimationFrame(() => rf.current && fit(rf.current, wrapper.current, graph, fitPadding, 400)) : 0;
    const t = same ? 0 : setTimeout(() => setMoving(false), 420);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(frame);
    };
  }, [graph, resetNonce, setNodes, fitPadding]);

  return (
    <>
      <EdgeMarkers />
      <ReactFlow
        className={moving ? "moving" : undefined}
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
        zIndexMode="manual"
        onInit={(i) => {
          rf.current = i;
          if (graph.bounds) fit(i, wrapper.current, graph, fitPadding);
        }}
        onNodeClick={(event, n) => {
          const g = graph.nodes.find((x) => x.id === n.id);
          if (g && (g.type !== "lane" || g.data.selectable)) onNode(g, !!(event.target as Element).closest(".cnt"));
        }}
        onNodeDragStop={() => onMoved?.(snapshotOf(rf.current?.getNodes() ?? []))}
        onPaneClick={onPane}
        proOptions={{ hideAttribution: false }}
      >
        <Background gap={22} size={1.4} color="var(--dot)" />
        <Controls showInteractive={false} onFitView={() => rf.current && fit(rf.current, wrapper.current, graph, fitPadding, 200)} fitViewOptions={{ padding: fitPadding, maxZoom: 1 }} />
      </ReactFlow>
    </>
  );
}

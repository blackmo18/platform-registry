"use client";
import { Background, Controls, ReactFlow, useNodesState, type FitViewOptions, type Node, type ReactFlowInstance } from "@xyflow/react";

type Padding = NonNullable<FitViewOptions["padding"]>;
import { useEffect, useRef, useState } from "react";
import type { Graph, GraphNode, NodeData } from "@/core/graph/types";
import { EdgeMarkers, edgeTypes, type FlowEdge } from "./edge";
import { nodeTypes } from "./nodes";

interface Props {
  graph: Graph;
  /** Bumped by Re-arrange: boxes glide back to their laid-out places. */
  resetNonce: number;
  onNode: (node: GraphNode) => void;
  onPane: () => void;
  /** Space kept free around the diagram when fitting it, e.g. room for the details box on the right. */
  fitPadding: Padding;
}

type FlowNode = Node<NodeData>;

const toNode = (n: GraphNode, className = ""): FlowNode =>
  n.type === "lane"
    ? { id: n.id, type: "lane", position: n.position, data: n.data, style: { width: n.width, height: n.height }, className, dragHandle: ".lh, .ln, .lane", selectable: false }
    : { id: n.id, type: "box", position: n.position, data: n.data, className, ...(n.parentId ? { parentId: n.parentId, extent: "parent" as const, expandParent: true } : {}) };

function toEdges(g: Graph): FlowEdge[] {
  const down = g.direction === "DOWN";
  return g.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? (down ? "sb" : "sr"),
    targetHandle: e.targetHandle ?? (down ? "tt" : "tl"),
    type: "flow",
    animated: e.animated,
    data: { label: e.label, quiet: e.quiet, variant: e.variant, arrow: e.arrow },
  }));
}

/**
 * The diagram. Nodes are React Flow state so they can be dragged; when the graph changes (a branch
 * folds) or Re-arrange is pressed, existing boxes glide to their new places and only new ones fade in.
 */
export function Canvas({ graph, resetNonce, onNode, onPane, fitPadding }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState(graph.nodes.map((n) => toNode(n)));
  const edges = toEdges(graph);
  const rf = useRef<ReactFlowInstance<FlowNode, FlowEdge> | null>(null);
  const shown = useRef({ graph, resetNonce });
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    const before = shown.current;
    if (before.graph === graph && before.resetNonce === resetNonce) return;
    shown.current = { graph, resetNonce };
    setMoving(true);
    setNodes((current) => {
      const had = new Set(current.map((n) => n.id));
      return graph.nodes.map((n) => toNode(n, had.has(n.id) ? "" : "enter"));
    });
    if (before.resetNonce !== resetNonce) rf.current?.fitView({ padding: fitPadding, maxZoom: 1, duration: 400 });
    const t = setTimeout(() => setMoving(false), 420);
    return () => clearTimeout(t);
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
        fitView
        fitViewOptions={{ padding: fitPadding, maxZoom: 1 }}
        minZoom={0.2}
        maxZoom={1.6}
        nodesConnectable={false}
        onInit={(i) => (rf.current = i)}
        onNodeClick={(_, n) => {
          const g = graph.nodes.find((x) => x.id === n.id);
          if (g && g.type !== "lane") onNode(g);
        }}
        onPaneClick={onPane}
        proOptions={{ hideAttribution: false }}
      >
        <Background gap={22} size={1.4} color="var(--dot)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </>
  );
}

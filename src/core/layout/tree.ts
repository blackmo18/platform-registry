import { edge } from "../graph/build";
import type { Graph, GraphEdge, GraphNode, NodeData } from "../graph/types";
import type { FeatureSpec } from "../graph/views/feature";

/** Sizes shared with the node styles in src/ui/canvas/canvas.css. */
export const SIZE = { box: 220, big: 250, call: 310, stepH: 74, callH: 136, gap: 14, row: 18 };
const X = { leftKids: -560, leftBranch: -230, rightBranch: 320, steps: 560, calls: 880 };

const heightOf = (d: NodeData) => (d.fields ? 52 + 25 * Math.max(d.fields.length, 1) : SIZE.stepH);
const at = (id: string, data: NodeData, x: number, y: number): GraphNode => ({ id, type: "box", position: { x, y }, data });
const branchEdge = (from: string, to: string, left: boolean): GraphEdge => edge(from, to, { arrow: false, ...(left ? { sourceHandle: "sl", targetHandle: "tr" } : {}) });

/**
 * Mind-map layout of a feature: contract on the left, process on the right, each step on its own row
 * with its calls beside it. Pure and deterministic; folded branches take one row.
 */
export function layoutFeatureTree(spec: FeatureSpec, closed: ReadonlySet<string>): Graph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const rootId = spec.root.id;

  // Left side
  const left: GraphNode[] = [];
  let y = 0;
  for (const b of spec.left) {
    const open = !closed.has(b.id);
    const y0 = y;
    if (open)
      for (const k of b.kids) {
        left.push(at(k.id, { ...k.data, left: true }, X.leftKids, y));
        edges.push(branchEdge(b.id, k.id, true));
        y += heightOf(k.data) + 16;
      }
    else y += 60;
    left.push(at(b.id, { ...b.data, open, count: b.kids.length }, X.leftBranch, (y0 + y - 16) / 2 - 26));
    edges.push(branchEdge(rootId, b.id, true));
    y += 40;
  }
  const midL = (y - 40) / 2;
  left.forEach((n) => (n.position.y -= midL));

  // Right side: the process
  const right: GraphNode[] = [];
  const open = !closed.has(spec.process.id);
  y = 0;
  if (open)
    for (const st of spec.process.steps) {
      const n = st.calls.length;
      const callsH = n ? n * SIZE.callH + (n - 1) * SIZE.gap : 0;
      const rowH = Math.max(SIZE.stepH, callsH);
      right.push(at(st.id, st.data, X.steps, y + (rowH - SIZE.stepH) / 2));
      edges.push(branchEdge(spec.process.id, st.id, false));
      st.calls.forEach((c, j) => {
        right.push(at(c.id, c.data, X.calls, y + (rowH - callsH) / 2 + j * (SIZE.callH + SIZE.gap)));
        edges.push(edge(st.id, c.id, { animated: true, variant: c.data.variant, arrow: true }));
      });
      y += rowH + SIZE.row;
    }
  else y += 60;
  right.push(at(spec.process.id, { ...spec.process.data, open, count: spec.process.steps.length }, X.rightBranch, (y - SIZE.row) / 2 - 26));
  edges.push(branchEdge(rootId, spec.process.id, false));
  const midR = (y - SIZE.row) / 2;
  right.forEach((n) => (n.position.y -= midR));

  nodes.push(at(rootId, spec.root.data, 0, -40), ...left, ...right);
  return { nodes, edges, root: rootId, aliases: spec.aliases, focus: spec.focus };
}

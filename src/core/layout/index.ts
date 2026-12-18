import type { Graph } from "../graph/types";
import { layoutFlat } from "./dagre";
import { layoutLanes } from "./lanes";

/**
 * Positions a graph. Graphs with groups become lanes, laid out and routed by ELK; others are placed by
 * dagre. Returns a new graph; the input is not changed.
 */
export async function layoutGraph(g: Graph): Promise<Graph> {
  return g.groups?.length ? layoutLanes(g) : layoutFlat(g);
}

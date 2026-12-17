import type { Field } from "../model/types";
import type { Variant } from "../kinds";

/** What the details box shows for a node. Plain data, built on the server. */
export interface Info {
  variant: Variant;
  title: string;
  description?: string;
  rows?: [string, string][];
  rules?: string[];
  map?: [string, string][];
  table?: { title: string; head: string[]; rows: string[][] };
  action?: { label: string; href: string };
  links?: { label: string; href?: string }[];
  /** Where to edit this, e.g. "architecture/platforms/school/platform.yaml:3". */
  source?: string;
  /** For a missing target: the file that should exist, and the command that creates it. */
  missing?: { expectedFile?: string; createCommand?: string; reason: string };
}

export type NodeData = {
  variant: Variant;
  label: string;
  sub?: string;
  /** Larger node, for the thing a view is about. */
  big?: boolean;
  /** Branch nodes of the feature tree: can be folded. */
  branch?: boolean;
  open?: boolean;
  count?: number;
  left?: boolean;
  /** Call cards: what is sent and what comes back. */
  io?: { sends?: string; gets?: string };
  /** Schema cards: a list of fields. */
  fields?: Field[];
  essential?: boolean;
  /** Calls into an essential function show a star. */
  star?: boolean;
  missing?: boolean;
  info: Info;
};

export interface GraphNode {
  id: string;
  type: "box" | "lane";
  position: { x: number; y: number };
  parentId?: string;
  width?: number;
  height?: number;
  data: NodeData;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  label?: string;
  /** Labels of quiet edges only show when the edge is lit. */
  quiet?: boolean;
  /** Draw in the colour of this variant (call lines in the feature tree). */
  variant?: Variant;
  animated?: boolean;
  arrow?: boolean;
}

export interface Group {
  id: string;
  title: string;
  note: string;
  items: string[];
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** For ELK views: lanes and the nodes inside them (before layout). */
  groups?: Group[];
  /** The node shown in the details box when nothing is selected. */
  root?: string;
  /** Extra hash ids that select a node, e.g. legacy "process_1_lookup" → "process:lookup". */
  aliases?: Record<string, string>;
  /** Nodes lit when a key is selected or hovered, where plain neighbours are not enough. */
  focus?: Record<string, string[]>;
  /** What the details box shows when nothing is selected. */
  overview?: Info;
  /** The direction ELK lays the graph out in. */
  direction?: "RIGHT" | "DOWN";
}

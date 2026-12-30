import type { Field } from "../model/types";
import type { Route } from "../layout/route";
import type { Variant } from "../kinds";

import type { Ladder } from "./views/dataflow-text";

/** What the details box shows for a node. Plain data, built on the server. */
export interface Info {
  variant: Variant;
  /** Overrides the name of the kind shown beside the title. */
  tag?: string;
  title: string;
  description?: string;
  /** How data moves through it: who it gets each input from and what it hands on. */
  how?: string;
  /** The same, laid out to scan: in, each step or call, out, and where it goes next. Shown in place of the sentence. */
  ladder?: Ladder;
  /** Something to improve that is not a problem: shown here only, never in the problems count or by check. */
  warning?: { text: string; fix: string };
  rows?: [string, string][];
  rules?: string[];
  map?: [string, string][];
  /** `lead`: each row is laid out on its own: its first cell on top, after the first head as a label, then the other heads and cells. */
  table?: { title: string; head: string[]; rows: string[][]; lead?: boolean };
  /** code links: the file and symbol, with a page to open on hosts whose URLs are known. */
  code?: { text: string; href?: string; planned?: boolean }[];
  /** A feature's tests, shown the same way. */
  tests?: Info["code"];
  /** A feature that is designed but not served yet. */
  draft?: boolean;
  action?: { label: string; href: string };
  links?: { label: string; href?: string }[];
  /** Where to edit this, e.g. "architecture/platforms/school/platform.yaml:3". */
  source?: string;
  /** For a missing target: the file that should exist, and the command that creates it. */
  missing?: { expectedFile?: string; createCommand?: string; reason: string };
  /** A command or snippet to copy, e.g. the export command for a final group. */
  command?: { label: string; text: string; note?: string };
}

export type NodeData = {
  variant: Variant;
  label: string;
  sub?: string;
  /** Larger node, for the thing a view is about. */
  big?: boolean;
  /** Boxes around other nodes that can be clicked and highlighted like a node. */
  selectable?: boolean;
  /** A box drawn inside a lane. */
  nested?: boolean;
  /** Landing page filter: a platform the picked ones connect to, and what is in it. Drawn faded. */
  faint?: boolean;
  /** Branch nodes of the feature tree: can be folded. */
  branch?: boolean;
  open?: boolean;
  count?: number;
  left?: boolean;
  /** Call cards: what is sent and what comes back. */
  io?: { sends?: string; gets?: string };
  /** A dependency card beside the steps: drawn as wide as a call card. */
  uses?: boolean;
  /** Schema cards: a list of fields. */
  fields?: Field[];
  essential?: boolean;
  /** Functions, libraries and service resources: the widest level that may use it, shown as a chip. */
  reach?: Reach;
  /** Calls into an essential function show a star. */
  star?: boolean;
  missing?: boolean;
  /** Steps and groups: what it takes in and what it hands on, e.g. "ValidRequest → StudentRecord". */
  flow?: string;
  /** Feature-page steps and groups: the lines their title is given (1 or 2); the box is drawn at the matching height. */
  titleLines?: number;
  /** Feature-page groups with pills: the pills go on a row of their own, so the title keeps the full width. */
  pillRow?: boolean;
  /** Steps and groups: how many events or messages it publishes. */
  emits?: number;
  /** A step with `next: end`: the process stops here. */
  ends?: boolean;
  /** Groups and functions marked final; "changed" when a final function no longer matches its fingerprint. */
  final?: "final" | "changed";
  /** A group a step starts with `async: true` (pill), or a step that starts one (corner icon). */
  async?: boolean;
  /** A feature that is designed but not served yet: a dashed DRAFT tag. */
  draft?: boolean;
  /** Steps and groups: the design pattern of the code behind it. */
  pattern?: string;
  /** A group whose steps run side by side. */
  parallel?: boolean;
  /** A group with the same content as a service function of its id: the function's name. */
  swap?: string;
  info: Info;
};

/** Who may use a function, library or resource: everyone, its platform, its service, or only its own library. */
export type Reach = "global" | "platform" | "service" | "library";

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
  /** What is drawn on the line: a word or a name. The rest goes in `detail`. */
  label?: string;
  /** The full text, shown in the details box under Connections. The label stands in when there is none. */
  detail?: string;
  /** Labels of quiet edges only show when the edge is lit. */
  quiet?: boolean;
  /** Draw in the colour of this variant (call lines in the feature tree). */
  variant?: Variant;
  animated?: boolean;
  arrow?: boolean;
  /** Set by routed layouts: the way this line takes between its two boxes. */
  route?: Route;
  /** A process link (`next:`): drawn in the accent colour, from its sender's right to its target's left. */
  flow?: boolean;
}

export interface Group {
  id: string;
  title: string;
  note: string;
  items: string[];
  /** The lane this box is drawn inside. A lane comes before the boxes it holds. */
  parent?: string;
  /** A level chip on the box's header: function boxes say who may use what is inside. */
  reach?: Reach;
}

/** A card behind a platform or service card, drawn when that one is opened (see `openChain`). */
export interface Chained {
  parent: string;
  node: GraphNode;
  edge: GraphEdge;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Service and platform pages: what is behind their platform and service cards, each after its parent. They start folded. */
  chain?: Chained[];
  /** For server-laid-out views: lanes and the nodes inside them (before layout). */
  groups?: Group[];
  /** The node shown in the details box when nothing is selected. */
  root?: string;
  /** Extra hash ids that select a node, e.g. legacy "process_1_lookup" → "process:lookup". */
  aliases?: Record<string, string>;
  /** Nodes lit besides the neighbours when a key is selected or hovered. */
  also?: Record<string, string[]>;
  /** Nodes lit when a key is selected or hovered, where plain neighbours are not enough. */
  focus?: Record<string, string[]>;
  /** What the details box shows when nothing is selected. */
  overview?: Info;
  /** The direction dagre lays the graph out in. */
  direction?: "RIGHT" | "DOWN";
  /** Give each line a visible label and a path around boxes. Needs direction "DOWN". */
  routed?: boolean;
  /** Set by routed layouts: everything drawn, lines and labels included, which can reach past the boxes. */
  bounds?: { x: number; y: number; width: number; height: number };
}

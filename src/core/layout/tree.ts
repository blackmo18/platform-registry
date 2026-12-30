import { edge } from "../graph/build";
import { nodeId } from "../graph/ids";
import { REACH_GROUP, REACH_ORDER } from "../graph/info";
import type { Graph, GraphEdge, GraphNode, NodeData, Reach } from "../graph/types";
import type { Branch, FeatureSpec, Kid, Target } from "../graph/views/feature";

/** Sizes shared with the node styles in src/ui/canvas/canvas.css. */
/** `cardH` is the height a card with a title and one line under it is really drawn at: stack by this. */
export const SIZE = { box: 220, big: 250, call: 310, stepH: 74, cardH: 86, useH: 86, gap: 14, row: 18 };
/**
 * The box around a group of steps: title space on top, padding around, space between two boxes.
 */
const GROUP = { head: 72, pad: 22, gap: 24, noteLine: 19, noteChars: 36, pills: 26 };
/** A step's title: 16px bold in a 192px box wraps after about 22 characters; .bt shows at most 2 lines. */
const TITLE = { chars: 22, line: 20, max: 2 };
/**
 * A group's title over the box's inner width (264 − 2 × 18 padding): about 28 characters a line, at most 2.
 * A title that still wraps where the layout planned one line ends in "…" on that line, as before.
 */
const HEAD = { chars: 28, width: 228 };
/** Widths a group's pills are drawn at (.emt, .par, .asy, .pat, .fin, .swp, .ends in theme.css), a little generous, and the gap between them. */
const PILL = { emits: 38, parallel: 98, async: 70, final: 60, changed: 112, swap: 50, ends: 56, patternChar: 6.5, gap: 6 };

/** The height a box is drawn at (see .sch in theme.css): title and padding, then one 26px row per field; without fields, a title may take two lines. */
export const heightOf = (d: NodeData) => (d.fields ? 72 + 26 * Math.max(d.fields.length, 1) : stepHeight(d));
const at = (id: string, data: NodeData, x: number, y: number): GraphNode => ({ id, type: "box", position: { x, y }, data });
const branchEdge = (from: string, to: string, left: boolean): GraphEdge => edge(from, to, { arrow: false, ...(left ? { sourceHandle: "sl", targetHandle: "tr" } : {}) });

type Step = FeatureSpec["process"]["steps"][number];

/** A box of function cards for one level. Its chip says who may use them; lines still end on the cards. */
const LEVEL = { head: 58, pad: 16 };

/**
 * Where each column starts. Every column is placed from the outer width of the one beside it (boxes
 * included) plus the same GAP, so the space between any two neighbouring columns is the same.
 * Widths match .bx (220), .bx.big (300) and .bx.grp (170) in theme.css.
 */
const GAP = 120;
const W = { big: 300, grp: 170, stepBox: SIZE.box + GROUP.pad * 2 };
const stepsOuter = W.big + GAP + W.grp + GAP;
export const X = {
  leftBranch: -GAP - W.grp,
  rightBranch: W.big + GAP,
  steps: stepsOuter + GROUP.pad,
  /** Where the first column of calls starts; each column after it follows from what it holds. */
  calls: stepsOuter + W.stepBox + GAP,
};
function levelBox(id: string, reach: Reach, x: number, y: number, width: number, height: number, holds: string[]): GraphNode {
  const { title, note } = REACH_GROUP[reach];
  return {
    id, type: "lane", position: { x, y }, width, height,
    data: { variant: "branch", label: title, sub: note, reach, nested: true, selectable: true, info: { variant: "branch", tag: "Group", title, description: note, rows: [["Holds", holds.join(", ")]] } },
  };
}

/** Neighbouring steps that share a group. Steps without one share a plain box (group undefined). */
function groupSteps(steps: Step[]) {
  return steps.reduce<{ group?: string; steps: Step[] }[]>((runs, st) => {
    const last = runs.at(-1);
    return last && last.group === st.group ? [...runs.slice(0, -1), { group: st.group, steps: [...last.steps, st] }] : [...runs, { group: st.group, steps: [st] }];
  }, []);
}

/** Lines a box's note wraps to. Errs on the long side, so the note never reaches the first step. */
function noteLines(note: string, chars = GROUP.noteChars) {
  return note.split(/\s+/).reduce(
    ({ lines, used }, word) => (used && used + 1 + word.length > chars ? { lines: lines + 1, used: word.length } : { lines, used: used ? used + 1 + word.length : word.length }),
    { lines: 1, used: 0 },
  ).lines;
}

/**
 * The height a step box is drawn at. The box is given this height (see .fixed in theme.css), so a
 * title that wraps in one browser and not another never changes the spacing between steps.
 */
export const titleLines = (d: NodeData) => Math.min(noteLines(d.label, TITLE.chars), TITLE.max);
export const stepHeight = (d: NodeData) => SIZE.cardH + (titleLines(d) - 1) * TITLE.line;
/** A step box at its planned height, its title clamped to the lines that height holds. */
const stepAt = (st: Step, x: number, y: number): GraphNode => ({ ...at(st.id, { ...st.data, titleLines: titleLines(st.data) }, x, y), height: stepHeight(st.data) });

/**
 * Rows a group's pills (↗ n, parallel, async, pattern, final, ⇄ fn, ends) take under its title, where they wrap.
 * 0 when it has none.
 */
export function pillRows(d: NodeData) {
  const widths = [
    d.emits ? PILL.emits : 0, d.parallel ? PILL.parallel : 0, d.async ? PILL.async : 0, d.pattern ? 18 + PILL.patternChar * d.pattern.length : 0,
    d.final ? (d.final === "changed" ? PILL.changed : PILL.final) : 0, d.swap ? PILL.swap : 0, d.ends ? PILL.ends : 0,
  ].filter(Boolean);
  let rows = 0;
  let used = HEAD.width;
  for (const w of widths) {
    if (used + PILL.gap + w > HEAD.width) {
      rows++;
      used = w;
    } else used += PILL.gap + w;
  }
  return rows;
}

/** The box for steps outside any group, named after the process; a second such run gets "-2". */
function plainBoxId(taken: ReadonlyMap<string, unknown>) {
  const id = nodeId.group("steps-process");
  let free = id;
  for (let n = 2; taken.has(free); n++) free = `${id}-${n}`;
  return free;
}

/**
 * The process as boxes of steps, stacked with one gap. The calls sit in their own column, level with
 * their step where there is room and pushed down where there is not, in step order so lines never cross.
 */
function layoutProcess(spec: FeatureSpec, closed: ReadonlySet<string>) {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const boxOf = new Map<string, string>();
  const boxes = new Map<string, Step[]>();
  /** The middle of each step: the cards it uses are placed once every step is. */
  const centre = new Map<string, number>();
  /** Where a link leaves or meets each step or box, by height. */
  const port = new Map<string, number>();

  // The process as items: a box of steps, or a step on its own (only among groups).
  const byId = new Map(spec.process.groups.map((g) => [g.id, g]));
  const numbered = spec.process.steps.some((st) => st.group);
  type Item = { id: string; group?: FeatureSpec["process"]["groups"][number]; steps: Step[]; lone: boolean };
  const items: Item[] = [];
  for (const run of groupSteps(spec.process.steps)) {
    const group = run.group ? byId.get(run.group) : undefined;
    if (!group && numbered) for (const st of run.steps) items.push({ id: st.id, steps: [st], lone: true });
    else {
      const id = group && !boxes.has(group.boxId) ? group.boxId : plainBoxId(boxes);
      boxes.set(id, run.steps);
      items.push({ id, group, steps: run.steps, lone: false });
    }
  }
  const itemOf = new Map(items.flatMap((it) => [[it.id, it.id], ...it.steps.map((st): [string, string] => [st.id, it.id])]));

  // Columns: what a written link reaches sits one column right of what sends it; anything without a
  // written incoming link stays in column 0 so Process branches to it. Loops are an error (see flow.ts);
  // the cap keeps one finite.
  const col = new Map(items.map((it) => [it.id, 0]));
  const between = spec.process.links
    .filter((l) => !l.implicit && !l.stay)
    .map((l) => ({ ...l, a: itemOf.get(l.from), b: itemOf.get(l.to) }))
    .filter((l): l is typeof l & { a: string; b: string } => !!l.a && !!l.b && l.a !== l.b);
  for (let changed = true, round = 0; changed && round < items.length; round++) {
    changed = false;
    for (const l of between) {
      const want = col.get(l.a)! + 1;
      if (want > col.get(l.b)!) {
        col.set(l.b, Math.min(want, items.length));
        changed = true;
      }
    }
  }
  const colX = (c: number) => X.steps + c * (W.stepBox + GAP);
  // Groups reached via a written `next:` link from a step are not numbered or auto-incremented.
  const calledByStep = new Set(
    spec.process.links
      .filter((l) => !l.implicit && !l.stay && !boxes.has(l.from) && boxes.has(l.to))
      .map((l) => l.to),
  );
  let n = 0;
  let maxBottom = 0;
  // Stack items per column; written links start their target below the sender's box so arrows run downward.
  const colTop = new Map<number, number>();
  const itemBottom = new Map<string, number>();
  for (const it of items) {
    const c = col.get(it.id)!;
    const x = colX(c);
    const afterSender = Math.max(0, ...between.filter((l) => l.b === it.id).map((l) => (itemBottom.get(l.a) ?? 0) + GROUP.gap));
    const top = Math.max(colTop.get(c) ?? 0, afterSender);
    let height: number;
    if (it.lone) {
      const st = it.steps[0];
      height = stepHeight(st.data);
      nodes.push(stepAt(st, x, top));
      centre.set(st.id, top + height / 2);
      port.set(st.id, top + height / 2);
    } else {
      const inside: GraphNode[] = [];
      const name = it.group?.data.label ?? spec.process.data.label;
      const note = it.group?.data.sub ?? `${it.steps.length} step${it.steps.length === 1 ? "" : "s"}`;
      const title = numbered && !calledByStep.has(it.id) ? `${++n}. ${name}` : name;
      const flowLine = it.group?.data.flow ? 1 : 0;
      const pills = it.group ? pillRows(it.group.data) : 0;
      const headLines = Math.min(noteLines(title, HEAD.chars), TITLE.max);
      let y = top + GROUP.head + (headLines - 1) * TITLE.line + pills * GROUP.pills + (noteLines(note) - 1 + flowLine) * GROUP.noteLine;
      for (const st of it.steps) {
        const h = stepHeight(st.data);
        inside.push({ ...stepAt(st, GROUP.pad, y - top), parentId: it.id });
        boxOf.set(st.id, it.id);
        centre.set(st.id, y + h / 2);
        port.set(st.id, y + h / 2);
        y += h + SIZE.row;
      }
      port.set(it.id, top + 30);
      height = y - SIZE.row + GROUP.pad - top;
      const data: NodeData = it.group
        ? { ...it.group.data, label: title, titleLines: headLines, ...(pills ? { pillRow: true } : {}), info: { ...it.group.data.info, title } }
        : {
            variant: "branch", label: title, titleLines: headLines, sub: note, selectable: true,
            info: { variant: "branch", tag: "Group", title, description: note, rows: [["Steps", it.steps.map((st) => st.data.label).join(", ")]] },
          };
      // A box goes before its steps: React Flow needs the parent first.
      nodes.push({ id: it.id, type: "lane", position: { x: x - GROUP.pad, y: top }, width: W.stepBox, height, data }, ...inside);
    }
    // Process branches into the first column; further columns are reached by their links.
    if (c === 0) edges.push(branchEdge(spec.process.id, it.lone ? it.steps[0].id : it.id, false));
    const bottom = top + height;
    itemBottom.set(it.id, bottom);
    colTop.set(c, bottom + GROUP.gap);
    maxBottom = Math.max(maxBottom, bottom);
  }
  // Written links: from the sender's right into the target's left. A box end meets it at its title.
  spec.process.links.forEach((l, i) => {
    if ((l.implicit && !l.fallthrough) || !port.has(l.from) || !port.has(l.to)) return;
    // An else or a fall-through to what sits below it in the same column is the order itself: the
    // numbering shows it, so no line. Drawn only when its target was moved to another column.
    if (l.stay && col.get(itemOf.get(l.from) ?? "") === col.get(itemOf.get(l.to) ?? "")) return;
    const handle = (id: string, side: "s" | "t") => (boxes.has(id) ? (side === "s" ? "fsr" : "ftl") : side === "s" ? "sr" : "tl");
    // Dotted and coloured by what it points at, like a line to a dependency: a step's kind, or a box's first step.
    const target = boxes.get(l.to)?.[0] ?? spec.process.steps.find((st) => st.id === l.to);
    edges.push({
      ...edge(l.from, l.to, { animated: true, variant: target?.data.variant, arrow: true, label: l.fallthrough ? "otherwise" : l.when ?? (l.pass?.length ? `passes ${l.pass.join(", ")}` : undefined), quiet: !l.when && !l.fallthrough }),
      id: `flow:${i}:${l.from}->${l.to}`, sourceHandle: handle(l.from, "s"), targetHandle: handle(l.to, "t"), flow: true,
    });
  });
  const shift = Math.max(...col.values(), 0) * (W.stepBox + GAP);
  // A line goes to the first card of a chain (platform or service), whichever card behind it the step calls.
  const { targets } = spec.process;
  const behind = (t: Target): Target[] => targets.filter((k) => k.parent === t.id);
  const chain = (t: Target): Chain => ({ target: t, kids: behind(t).map(chain) });
  const idsOf = (c: Chain): string[] => [c.target.id, ...c.kids.flatMap(idsOf)];
  const pending: Pending[] = targets.filter((t) => !t.parent).map((target, order) => {
    const whole = chain(target);
    const ids = new Set(idsOf(whole));
    return {
      target, order, kids: whole.kids,
      callers: spec.process.steps.flatMap((st) => {
        const verbs = [...new Set(st.uses.filter((u) => ids.has(u.target)).flatMap((u) => u.verb.split(" · ")))];
        return verbs.length ? [{ step: st.id, centre: centre.get(st.id)!, verb: verbs.join(" · ") }] : [];
      }),
    };
  });
  let callsTop = 0;
  let callsEnd = -Infinity;
  let edgeX = X.calls + shift;
  for (const tier of [1, 2, 3]) {
    const list = pending.filter((p) => p.target.tier === tier);
    if (!list.length) continue;
    // A column with a level box is wider by the box's padding; an empty column takes no room.
    const boxed = list.some((p) => p.target.lane);
    const x = edgeX + (boxed ? LEVEL.pad : 0);
    edgeX = x + SIZE.call + (boxed ? LEVEL.pad : 0) + GAP;
    const placed = placeColumn(list, x, nodes, edges, boxOf, closed);
    callsTop = Math.min(callsTop, placed.top);
    callsEnd = Math.max(callsEnd, placed.end);
  }
  return { nodes, edges, boxOf, boxes, middle: (callsTop + Math.max(maxBottom, callsEnd)) / 2 };
}

/** A card and the cards behind it: a platform's services, a service's features. */
type Chain = { target: Target; kids: Chain[] };
/** A card the steps use, with every step that uses it: where each one sits and the verb on its line. */
type Pending = Chain & { order: number; callers: { step: string; centre: number; verb: string }[] };
const middleOf = (ps: Pending[]) => {
  const ys = ps.flatMap((p) => p.callers.map((c) => c.centre));
  return ys.reduce((a, y) => a + y, 0) / ys.length;
};

/**
 * One column of cards. A card wants to sit level with the middle of the steps that use it; a level box
 * of function cards, with the middle of its cards' steps. Sorted by where they want to be and stacked
 * without overlap, so lines from earlier steps stay above lines from later ones.
 */
function placeColumn(list: Pending[], x: number, nodes: GraphNode[], edges: GraphEdge[], boxOf: Map<string, string>, closed: ReadonlySet<string>) {
  type Item = { want: number; order: number; height: number; boxed: boolean; place: (top: number) => void };
  // One line per step, many steps to one card. Its verb shows when the line is lit.
  const link = (p: Pending) => {
    for (const c of p.callers) edges.push(edge(c.step, p.target.id, { animated: true, variant: p.target.data.variant, arrow: true, label: c.verb, quiet: true }));
  };
  /** An open platform or service is as tall as the cards behind it, which sit in the next column to the right. */
  const shown = (c: Chain) => (closed.has(c.target.id) ? [] : c.kids);
  const heightOfChain = (c: Chain): number => Math.max(SIZE.useH, shown(c).reduce((h, k) => h + heightOfChain(k) + SIZE.gap, -SIZE.gap));
  const draw = (c: Chain, cx: number, top: number) => {
    const { id, data } = c.target;
    nodes.push(at(id, c.kids.length ? { ...data, count: c.kids.length, open: !closed.has(id) } : data, cx, top + (heightOfChain(c) - SIZE.useH) / 2));
    let y = top;
    for (const k of shown(c)) {
      edges.push(edge(id, k.target.id, { variant: k.target.data.variant, animated: true, arrow: true }));
      draw(k, cx + SIZE.call + GAP, y);
      y += heightOfChain(k) + SIZE.gap;
    }
  };
  const items: Item[] = list.filter((p) => !p.target.lane).map((p) => ({
    want: middleOf([p]) - heightOfChain(p) / 2, order: p.order, height: heightOfChain(p), boxed: false,
    place: (top) => { draw(p, x, top); link(p); },
  }));
  for (const reach of REACH_ORDER) {
    const inBox = list.filter((p) => p.target.lane === reach).sort((a, b) => middleOf([a]) - middleOf([b]) || a.order - b.order);
    if (!inBox.length) continue;
    const boxId = nodeId.group(`calls-${reach}`);
    const height = LEVEL.head + inBox.length * SIZE.useH + (inBox.length - 1) * SIZE.gap + LEVEL.pad;
    items.push({
      want: middleOf(inBox) - height / 2, order: inBox[0].order, height, boxed: true,
      place: (top) => {
        nodes.push(levelBox(boxId, reach, x - LEVEL.pad, top, SIZE.call + LEVEL.pad * 2, height, inBox.map((p) => p.target.data.label)));
        inBox.forEach((p, j) => {
          nodes.push({ ...at(p.target.id, p.target.data, LEVEL.pad, LEVEL.head + j * (SIZE.useH + SIZE.gap)), parentId: boxId });
          boxOf.set(p.target.id, boxId);
          link(p);
        });
      },
    });
  }
  items.sort((a, b) => a.want - b.want || Number(a.boxed) - Number(b.boxed) || a.order - b.order);
  let top = Infinity;
  let end = -Infinity;
  for (const it of items) {
    const y = Math.max(it.want, end + (it.boxed ? GROUP.gap : SIZE.gap));
    it.place(y);
    top = Math.min(top, y);
    end = y + it.height;
  }
  return { top: items.length ? top : 0, end };
}

/**
 * What lights a card also lights the box it sits in; a box lights everything its cards light; the
 * process lights everything in it. `open` is false when the process is folded.
 */
function focusWithBoxes(spec: FeatureSpec, boxOf: Map<string, string>, boxes: Map<string, Step[]>, open: boolean) {
  const focus: Record<string, string[]> = Object.fromEntries(
    Object.entries(spec.focus).map(([key, ids]) => [key, [...new Set([...ids, ...ids.flatMap((id) => boxOf.get(id) ?? [])])]]),
  );
  const held = new Map<string, string[]>();
  for (const [card, box] of boxOf) held.set(box, [...(held.get(box) ?? []), card]);
  for (const [boxId, steps] of boxes) held.set(boxId, steps.map((st) => st.id));
  // A box also lights what its own links reach (focus of the box itself, from the view).
  const ofBox = [...held].map(([boxId, cards]) => [boxId, [...new Set([boxId, ...(focus[boxId] ?? []), ...cards.flatMap((c) => focus[c] ?? [c])])]]);
  if (!open) return { ...focus, ...Object.fromEntries(ofBox) };
  const calls = spec.process.targets.map((t) => t.id);
  const inProcess = [...boxes.keys(), ...[...boxOf].filter(([, b]) => b.startsWith(nodeId.group("calls-")) || boxes.has(b)).flatMap(([c, b]) => [c, b])];
  return { ...focus, ...Object.fromEntries(ofBox), [spec.process.id]: [spec.root.id, spec.process.id, ...new Set(inProcess), ...calls] };
}

/**
 * Mind-map layout of a feature: contract on the left, process on the right in boxes of steps with the
 * calls beside them. Pure and deterministic; folded branches take one row.
 */
export function layoutFeatureTree(spec: FeatureSpec, closed: ReadonlySet<string>): Graph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const rootId = spec.root.id;

  // Left side
  // The left columns are as wide as what they hold: a level box adds its padding.
  const boxedLeft = spec.left.some((b) => !closed.has(b.id) && b.kids.some((k) => k.lane));
  const pad = boxedLeft ? LEVEL.pad : 0;
  const kidsX = X.leftBranch - GAP - pad - SIZE.box;
  const grandX = kidsX - pad - GAP - SIZE.box;
  const left: GraphNode[] = [];
  /** Dependency cards that sit in a level box, and that box. */
  const leftBoxOf = new Map<string, string>();
  let y = 0;
  // A box with boxes of its own (an endpoint and its request, response, errors):
  // they stack in a further column, and the box sits level with their middle.
  const hang = (k: Omit<Kid, "lane">, x: number) => {
    const top = y;
    const open = !k.folds || !closed.has(k.id);
    const kids = open ? (k.kids ?? []) : [];
    for (const g of kids) {
      edges.push(branchEdge(k.id, g.id, true));
      hang(g, x === kidsX ? grandX : x - GAP - SIZE.box);
    }
    const h = heightOf(k.data);
    const ky = kids.length ? Math.max(top, (top + y - SIZE.row) / 2 - h / 2) : y;
    left.push(at(k.id, { ...k.data, left: true, ...(k.folds ? { open, count: k.kids!.length } : {}) }, x, ky));
    y = Math.max(y, ky + h + SIZE.row);
  };
  /** A branch and what hangs off it. `shift` moves it left, to make room for the function between it and the feature. */
  const hangBranch = (b: Branch, parent: string, shift = 0) => {
    const open = !closed.has(b.id);
    const y0 = y;
    if (open)
      for (const [i, k] of b.kids.entries()) {
        edges.push(branchEdge(b.id, k.id, true));
        if (k.lane) {
          // The first card of a level opens its box; the box takes the cards of that level that follow.
          if (b.kids[i - 1]?.lane === k.lane) continue;
          const list = b.kids.slice(i).filter((x, j, all) => x.lane === k.lane && all.slice(0, j).every((y) => y.lane === k.lane));
          const boxId = nodeId.group(`deps-${k.lane}`);
          const inner = list.map((x) => heightOf(x.data));
          const height = LEVEL.head + inner.reduce((a, h) => a + h, 0) + (list.length - 1) * SIZE.row + LEVEL.pad;
          left.push(levelBox(boxId, k.lane, kidsX - LEVEL.pad, y, SIZE.box + LEVEL.pad * 2, height, list.map((x) => x.data.label)));
          let iy = LEVEL.head;
          list.forEach((x, j) => {
            left.push({ ...at(x.id, { ...x.data, left: true }, LEVEL.pad, iy), parentId: boxId });
            leftBoxOf.set(x.id, boxId);
            iy += inner[j] + SIZE.row;
          });
          y += height + SIZE.row;
          continue;
        }
        hang(k, kidsX - shift);
      }
    else y += 60;
    left.push(at(b.id, { ...b.data, open, count: b.kids.length }, X.leftBranch - shift, (y0 + y - SIZE.row) / 2 - 26));
    edges.push(branchEdge(parent, b.id, true));
    y += 40;
  };
  if (spec.fn) {
    // Next to the feature: Entry and its endpoint, then the callers, all lead into it.
    const { id, data, entry, kids } = spec.fn;
    const x = -GAP - SIZE.box;
    const ends: number[] = [];
    if (entry) {
      hangBranch(entry, id, SIZE.box + GAP);
      ends.push(left[left.length - 1].position.y + 26);
    }
    for (const k of kids) {
      edges.push(branchEdge(id, k.id, true));
      hang(k, x - GAP - SIZE.box);
      ends.push(left[left.length - 1].position.y + heightOf(k.data) / 2);
    }
    const middle = ends.length ? (ends[0] + ends[ends.length - 1]) / 2 : heightOf(data) / 2;
    left.push(at(id, { ...data, left: true }, x, middle - heightOf(data) / 2));
    edges.push(branchEdge(rootId, id, true));
    y = Math.max(y, middle + heightOf(data) / 2) + (kids.length ? 40 : 0);
  }
  for (const b of spec.left) hangBranch(b, rootId);
  const midL = (y - 40) / 2;
  // Cards inside a level box sit relative to it, so only what is outside a box moves.
  left.forEach((n) => !n.parentId && (n.position.y -= midL));

  // Right side: the process
  const open = !closed.has(spec.process.id);
  const process = open ? layoutProcess(spec, closed) : { nodes: [], edges: [], boxOf: new Map<string, string>(), boxes: new Map<string, Step[]>(), middle: 30 };
  const midR = process.middle;
  const processNode = at(spec.process.id, { ...spec.process.data, open, count: spec.process.steps.length }, X.rightBranch, midR - 26);
  edges.push(...process.edges, branchEdge(rootId, spec.process.id, false));
  // Steps sit inside their box, so only what is outside a box moves to centre the side.
  const right = [...process.nodes, processNode].map((n) => (n.parentId ? n : { ...n, position: { x: n.position.x, y: n.position.y - midR } }));

  nodes.push(at(rootId, spec.root.data, 0, -40), ...left, ...right);
  const boxOf = new Map([...leftBoxOf, ...process.boxOf]);
  return { nodes, edges, root: rootId, aliases: spec.aliases, focus: focusWithBoxes(spec, boxOf, process.boxes, open) };
}

"use client";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { CSSProperties } from "react";
import { KINDS } from "@/core/kinds";
import type { NodeData } from "@/core/graph/types";
import { cx } from "../cx";
import { DraftTag, KindIcon } from "../icons";
import { useNodeState } from "../state/highlight";

export type BoxNode = Node<NodeData, "box">;
export type LaneNode = Node<NodeData, "lane">;

/** The level chip: who may use this function, library or resource. */
const REACH: Record<NonNullable<NodeData["reach"]>, [string, string]> = {
  global: ["Global", "Any platform may use it"],
  platform: ["Platform", "Only this platform's services may use it"],
  service: ["Service", "Only this service and its features may use it"],
  library: ["Private", "Only its own library may use it"],
};

const colorOf = (d: NodeData) => ({ "--k": `var(${KINDS[d.variant].color})` }) as CSSProperties;

/** The mark of an async call: the caller goes on without waiting. Drawn in a step's top-right corner. */
function AsyncIcon() {
  return (
    <svg className="asyi" width="16" height="16" viewBox="0 0 16 16" role="img" aria-label="Async: does not wait">
      <title>Async: starts a group and goes on without waiting</title>
      <path d="M1.5 3H14.5 M12 1 14.5 3 12 5 M3.5 5.4v.8 M3.5 8.4v.8 M3.5 11.5a1.5 1.5 0 0 0 1.5 1.5h.4 M7.6 13h1.1 M10.9 13h1.1 M12 11 14.5 13 12 15" />
    </svg>
  );
}

/** Every box on every diagram. What it shows depends on the data: fields, sends/gets, a fold count. */
export function Box({ id, data }: NodeProps<BoxNode>) {
  const state = useNodeState(id);
  const tag = data.essential ? "Essential" : KINDS[data.variant].label;
  return (
    <div
      className={cx("bx", state, (data.io || data.uses) && "call", data.branch && "grp", data.left && data.branch && "l", data.left && !data.branch && data.count != null && "folds-left", data.big && "big", data.essential && "essential", data.missing && "missing", data.faint && "faint")}
      style={colorOf(data)}
      data-node-id={id}
    >
      <Handle type="target" position={Position.Left} id="tl" />
      <Handle type="target" position={Position.Right} id="tr" />
      <Handle type="target" position={Position.Top} id="tt" />
      {data.async && <AsyncIcon />}
      <div className="bk">
        <KindIcon variant={data.variant} />
        {tag && <span>{tag}</span>}
        {data.reach && <span className={cx("reach", data.reach)} title={REACH[data.reach][1]}>{REACH[data.reach][0]}</span>}
        {(data.essential || data.star) && <span className="star" title="Essential function">★</span>}
        {!!data.emits && <span className="emt" title={`Publishes ${data.emits} event${data.emits === 1 ? "" : "s"} or message${data.emits === 1 ? "" : "s"}`}>↗ {data.emits}</span>}
        {data.final && <span className={cx("fin", data.final)} title={data.final === "changed" ? "Marked final, but changed since: npm run check warns" : "Final: settled, not to be changed for a while"}>{data.final === "changed" ? "final · changed" : "final"}</span>}
        {data.draft && <DraftTag />}
        {data.pattern && <span className="pat" title="Design pattern of the code behind it">{data.pattern}</span>}
        {data.swap && <span className="swp" title={`Can be replaced by a call to fn ${data.swap}: same steps, in and out`}>⇄ fn</span>}
        {data.ends && <span className="ends" title="The process stops here (next: end)">ends</span>}
      </div>
      <div className="bt" title={data.label}>{data.label}</div>
      {data.sub && <div className="bs" title={data.sub}>{data.sub}</div>}
      {data.io && (
        <div className="io">
          <span>sends</span>
          <code title={data.io.sends}>{data.io.sends ?? "—"}</code>
          <span>gets</span>
          <code title={data.io.gets}>{data.io.gets ?? "—"}</code>
        </div>
      )}
      {data.fields && (
        <div className="sch">
          {data.fields.length ? data.fields.map((f) => (
            <div key={f.name}>
              <code title={f.name}>{f.name}</code>
              <span title={f.type}>{f.type}</span>
            </div>
          )) : <div><span>none</span></div>}
        </div>
      )}
      {data.count != null && (
        <span className={cx("cnt", data.left && "l")} title={data.open ? "Fold" : "Unfold"}>
          {data.open ? "−" : data.count}
        </span>
      )}
      <Handle type="source" position={Position.Right} id="sr" />
      <Handle type="source" position={Position.Left} id="sl" />
      <Handle type="source" position={Position.Bottom} id="sb" />
    </div>
  );
}

/** A group of boxes: a lane on the platform page, a group of steps on a feature page. Drag it by its title to move everything in it. */
export function Lane({ id, data }: NodeProps<LaneNode>) {
  const state = useNodeState(id);
  return (
    <div className={cx("lane", data.nested && "nested", data.selectable && "pick", data.variant === "platform" && "plat", data.faint && "faint", data.selectable && state)} style={data.variant === "platform" ? colorOf(data) : undefined}>
      <Handle type="target" position={Position.Left} id="tl" />
      {/* Process links meet a group box at its title, not halfway down. */}
      <Handle type="target" position={Position.Left} id="ftl" style={{ top: 30 }} />
      <Handle type="source" position={Position.Right} id="fsr" style={{ top: 30 }} />
      <div className="lhr">
        <div className="lh" title={data.label}>{data.label}</div>
        {!data.pillRow && <LanePills data={data} />}
      </div>
      {data.pillRow && <div className="lhr lpr"><LanePills data={data} /></div>}
      <div className="ln">{data.sub}</div>
      {data.flow && <div className="lio" title={data.flow}>{data.flow}</div>}
    </div>
  );
}

/** A group's pills: who may use it, what it publishes, how it runs and whether it is settled. */
function LanePills({ data }: { data: LaneNode["data"] }) {
  return (
    <>
      {data.reach && <span className={cx("reach", data.reach)} title={REACH[data.reach][1]}>{REACH[data.reach][0]}</span>}
      {!!data.emits && <span className="emt" title={`Publishes ${data.emits} event${data.emits === 1 ? "" : "s"} or message${data.emits === 1 ? "" : "s"}`}>↗ {data.emits}</span>}
      {data.parallel && (
        <span className="par" title="Parallel: its steps run side by side, and the group is done when all have finished">
          <svg viewBox="0 0 16 12" width="16" height="12" role="img" aria-label="Parallel: steps run side by side"><path d="M2 1v10 M2 3h10 M10 1l2 2-2 2 M2 9h10 M10 7l2 2-2 2" /></svg>
          parallel
        </span>
      )}
      {data.async && <span className="asy" title="Async: the step that starts it goes on without waiting, and nothing comes back">⇢ async</span>}
      {data.pattern && <span className="pat" title="Design pattern of the code behind it">{data.pattern}</span>}
      {data.final && <span className={cx("fin", data.final)} title={data.final === "changed" ? "Marked final, but changed since: npm run check warns" : "Final: settled, not to be changed for a while"}>{data.final === "changed" ? "final · changed" : "final"}</span>}
      {data.swap && <span className="swp" title={`Can be replaced by a call to fn ${data.swap}: same steps, in and out`}>⇄ fn</span>}
      {data.ends && <span className="ends" title="The process stops after this group (next: end)">ends</span>}
    </>
  );
}

export const nodeTypes = { box: Box, lane: Lane };

"use client";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { CSSProperties } from "react";
import { KINDS } from "@/core/kinds";
import type { NodeData } from "@/core/graph/types";
import { cx } from "../cx";
import { KindIcon } from "../icons";
import { useNodeState } from "../state/highlight";

export type BoxNode = Node<NodeData, "box">;
export type LaneNode = Node<NodeData, "lane">;

const colorOf = (d: NodeData) => ({ "--k": `var(${KINDS[d.variant].color})` }) as CSSProperties;

/** Every box on every diagram. What it shows depends on the data: fields, sends/gets, a fold count. */
export function Box({ id, data }: NodeProps<BoxNode>) {
  const state = useNodeState(id);
  const tag = data.essential ? "Essential function" : KINDS[data.variant].label;
  return (
    <div
      className={cx("bx", state, data.io && "call", data.branch && "grp", data.left && data.branch && "l", data.big && "big", data.essential && "essential", data.missing && "missing")}
      style={colorOf(data)}
      data-node-id={id}
    >
      <Handle type="target" position={Position.Left} id="tl" />
      <Handle type="target" position={Position.Right} id="tr" />
      <Handle type="target" position={Position.Top} id="tt" />
      <div className="bk">
        <KindIcon variant={data.variant} />
        {tag && <span>{tag}</span>}
        {(data.essential || data.star) && <span className="star" title="Essential function">★</span>}
      </div>
      <div className="bt">{data.label}</div>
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
              <code>{f.name}</code>
              <span>{f.type}</span>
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

/** A group of boxes on the platform page. Drag it by its title to move everything in it. */
export function Lane({ data }: NodeProps<LaneNode>) {
  return (
    <div className="lane">
      <div className="lh">{data.label}</div>
      <div className="ln">{data.sub}</div>
    </div>
  );
}

export const nodeTypes = { box: Box, lane: Lane };

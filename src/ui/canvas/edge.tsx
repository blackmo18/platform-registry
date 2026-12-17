"use client";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";
import type { CSSProperties } from "react";
import { KINDS, type Variant } from "@/core/kinds";
import { cx } from "../cx";
import { useEdgeState } from "../state/highlight";

export type FlowEdgeData = { label?: string; quiet?: boolean; variant?: Variant; arrow?: boolean };
export type FlowEdge = Edge<FlowEdgeData, "flow">;

/** One edge type for every diagram. It lights or dims itself from the highlight store. */
export function Flow({ id, data, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }: EdgeProps<FlowEdge>) {
  const state = useEdgeState(id);
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const colored = !!data?.variant;
  const style = (colored ? { "--e": `var(${KINDS[data!.variant!].color})` } : undefined) as CSSProperties | undefined;
  const showLabel = data?.label && (!data.quiet || state === "lit");
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={cx("fe", state, colored ? "colored" : "plain")}
        style={style}
        markerEnd={data?.arrow === false ? undefined : "url(#pr-arrow)"}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div className={cx("fel", state)} style={{ transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)` }}>
            {data!.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const edgeTypes = { flow: Flow };

/** Arrowheads take the colour of the line they end (context-stroke). */
export function EdgeMarkers() {
  return (
    <svg className="markers" aria-hidden="true">
      <defs>
        <marker id="pr-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 10 5 0 10z" fill="context-stroke" />
        </marker>
      </defs>
    </svg>
  );
}

"use client";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";
import type { CSSProperties } from "react";
import { KINDS, type Variant } from "@/core/kinds";
import { orthogonalPath, type Point, type Route } from "@/core/layout/route";
import { LABEL } from "@/core/layout/sizes";
import { cx } from "../cx";
import { useEdgeState } from "../state/highlight";

export type FlowEdgeData = { label?: string; quiet?: boolean; variant?: Variant; arrow?: boolean; route?: Route; flow?: boolean; labelAt?: Point };
export type FlowEdge = Edge<FlowEdgeData, "flow">;

/** One edge type for every diagram. It lights or dims itself from the highlight store. */
export function Flow({ id, data, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }: EdgeProps<FlowEdge>) {
  const state = useEdgeState(id);
  const route = data?.route;
  const [path, midX, midY] = route
    ? [orthogonalPath({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, route.points), route.label.x, route.label.y]
    : getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const { x: labelX, y: labelY } = data?.labelAt ?? { x: midX, y: midY };
  const colored = !!data?.variant;
  const style = (colored ? { "--e": `var(${KINDS[data!.variant!].color})` } : undefined) as CSSProperties | undefined;
  const markerEnd = data?.arrow === false
    ? undefined
    : colored
      ? `url(#pr-arrow-${KINDS[data!.variant!].color})`
      : state === "lit"
        ? "url(#pr-arrow-lit)"
        : "url(#pr-arrow-plain)";
  const showLabel = data?.label && (!data.quiet || state === "lit");
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={cx("fe", state, colored ? "colored" : "plain", data?.flow && "flowl")}
        style={style}
        markerEnd={markerEnd}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            className={cx("fel", state, route && "routed", data?.flow && "flowl")}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`, ...(route ? { width: LABEL.w } : {}) }}
          >
            {data!.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const edgeTypes = { flow: Flow };

const KIND_COLORS = [...new Set(Object.values(KINDS).map((k) => k.color))];

/**
 * Arrowheads for every edge colour. Uses explicit CSS custom properties instead of `context-stroke`
 * (which falls back to black in Chromium/Safari across separate SVG defs, making arrows invisible in dark mode).
 */
export function EdgeMarkers() {
  const markers: [string, string][] = [
    ["pr-arrow-plain", "var(--mute)"],
    ["pr-arrow-lit", "var(--acc)"],
    ...KIND_COLORS.map((c): [string, string] => [`pr-arrow-${c}`, `var(${c})`]),
  ];
  return (
    <svg className="markers" aria-hidden="true">
      <defs>
        {markers.map(([id, fill]) => (
          <marker key={id} id={id} viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto-start-reverse">
            <path d="M0 1 10 5 0 9z" fill={fill} />
          </marker>
        ))}
      </defs>
    </svg>
  );
}

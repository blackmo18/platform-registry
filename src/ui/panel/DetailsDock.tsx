"use client";
import { useState } from "react";
import type { Info } from "@/core/graph/types";
import { cx } from "../cx";
import { UiIcon } from "../icons";
import { Collapse } from "./Collapse";
import { Detail, KindTag } from "./Detail";
import { HashLink } from "./HashLink";
import { LayoutBar, type LayoutBarProps } from "./LayoutBar";

export interface Connection {
  id: string;
  out: boolean;
  name: string;
  label?: string;
}

interface Props {
  info: Info;
  nodeId: string | null;
  open: boolean;
  onToggle: () => void;
  connections: Connection[];
  onClear: () => void;
  onRearrange: () => void;
  /** Set on diagrams whose line labels can be switched on and off. */
  layout: Omit<LayoutBarProps, "onRearrange">;
  labels?: { shown: boolean; onChange: (shown: boolean) => void };
}

/** The floating details box over the top right of the diagram, with the layout bar (Re-arrange, Save, Discard) under it. */
export function DetailsDock({ info, nodeId, open, onToggle, connections, onClear, onRearrange, layout, labels }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="dock">
      <div className={cx("dp", open && "open")}>
        <button type="button" className="dh" aria-expanded={open} onClick={onToggle}>
          <KindTag info={info} />
          <strong>{info.title}</strong>
          <UiIcon name="chevron" />
        </button>
        <Collapse open={open} className="dc">
          <div className="db">
            <Detail info={info} />
            {labels && (
              <label className="opt">
                <input type="checkbox" checked={labels.shown} onChange={(e) => labels.onChange(e.target.checked)} />
                Show connection labels
              </label>
            )}
            {connections.length > 0 && (
              <>
                <h3>Connections</h3>
                <table className="conns">
                  <tbody>
                    {connections.map((c) => (
                      <tr key={c.id + c.out}>
                        <td className="arrow">{c.out ? "→" : "←"}</td>
                        <td><HashLink href={`#${c.id}`}>{c.name}</HashLink></td>
                        <td className="mute">{c.label ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {nodeId && (
              <div className="nodeid">
                <code title="Node id: add it to the URL after # to select this node">#{nodeId}</code>
                <button type="button" className="btn sm" onClick={copy}>
                  <UiIcon name="link" /> {copied ? "Copied" : "Copy link"}
                </button>
              </div>
            )}
            {nodeId && (
              <button type="button" className="btn sm back" onClick={onClear}>
                Back to overview
              </button>
            )}
          </div>
        </Collapse>
      </div>
      <LayoutBar {...layout} onRearrange={onRearrange} />
    </div>
  );
}

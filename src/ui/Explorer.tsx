"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { GraphNode } from "@/core/graph/types";
import type { PageView } from "@/core/page";
import type { Shell } from "@/core/search";
import { Canvas } from "./canvas/Canvas";
import { cx } from "./cx";
import { DetailsDock, type Connection } from "./panel/DetailsDock";
import { SidePanel } from "./panel/SidePanel";
import { Legend } from "./shell/Legend";
import { TopBar } from "./shell/TopBar";
import { setHash, useHash } from "./state/hash";
import { highlightFor, useHighlight } from "./state/highlight";
import { usePageLayout, type SavedLayout, type SaveLayout } from "./state/page-layout";
import { useUi } from "./state/ui";

/**
 * One page of the explorer: top bar, diagram, details box and side panel.
 * The page data comes from the server; the only client state is the URL hash (selection),
 * folded branches, the hovered card and UI preferences.
 */
export function Explorer({ page, layout, shell, saveLayoutAction }: { page: PageView; layout: SavedLayout | null; shell: Shell; saveLayoutAction: SaveLayout }) {
  const hash = useHash();
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const [hover, setHover] = useState<string | null>(null);
  const sideOpen = useUi((s) => s.sideOpen);
  const dockPref = useUi((s) => s.dockOpen);
  const setDock = useUi((s) => s.setDock);
  const showLabels = useUi((s) => s.showLabels);
  const setShowLabels = useUi((s) => s.setShowLabels);
  const narrow = useNarrow();

  useEffect(() => void useUi.persist.rehydrate(), []);

  const { graph, layout: layoutState, waiting, resetNonce, onMoved, rearrange } = usePageLayout(page, layout, closed, saveLayoutAction);

  const canonical = graph.aliases?.[hash] ?? hash;
  const selected = graph.nodes.some((n) => n.id === canonical && (n.type !== "lane" || n.data.selectable)) ? canonical : null;

  // An old-style link (#process_1_lookup) is rewritten to the stable id (#process:lookup).
  useEffect(() => {
    if (hash && canonical !== hash) setHash(canonical);
  }, [hash, canonical]);

  useEffect(() => {
    useHighlight.setState(highlightFor(graph, selected, hover));
  }, [graph, selected, hover]);
  useEffect(() => () => useHighlight.setState({ sel: null, keep: null, lit: null }), []);

  const node = selected ? graph.nodes.find((n) => n.id === selected) : undefined;
  const info = node?.data.info ?? page.overview;
  const connections: Connection[] =
    selected && !graph.focus?.[selected]
      ? graph.edges
          .filter((e) => e.source === selected || e.target === selected)
          .map((e) => {
            const other = e.source === selected ? e.target : e.source;
            return { id: other, out: e.source === selected, name: graph.nodes.find((n) => n.id === other)?.data.label ?? other, label: e.label };
          })
      : [];

  const onNode = (n: GraphNode, fold: boolean) => {
    if (fold && n.data.branch) {
      setClosed((c) => {
        const next = new Set(c);
        if (next.has(n.id)) next.delete(n.id);
        else next.add(n.id);
        return next;
      });
      return;
    }
    setHash(n.id);
  };

  const dockOpen = dockPref ?? !narrow;
  return (
    <div className="app">
      <TopBar crumbs={page.crumbs} shell={shell} />
      <div className={cx("main", !sideOpen && "sc")}>
        <div className="canvas" data-view={page.view}>
          <Legend variants={page.legend} />
          {!waiting && <Canvas graph={graph} onMoved={onMoved} showLabels={showLabels} resetNonce={resetNonce} onNode={onNode} onPane={() => setHash(null)} fitPadding={dockOpen && !narrow ? FIT_WITH_DOCK : FIT} />}
          <p className="canvas-hint">{page.hint}</p>
          <DetailsDock
            info={info}
            nodeId={selected}
            open={dockOpen}
            onToggle={() => setDock(!dockOpen)}
            connections={connections}
            onClear={() => setHash(null)}
            onRearrange={rearrange}
            layout={layoutState}
            labels={graph.routed ? { shown: showLabels, onChange: setShowLabels } : undefined}
          />
        </div>
        <SidePanel lists={page.lists} selected={selected} onSelect={setHash} onHover={setHover} />
      </div>
    </div>
  );
}

const FIT = { top: "70px", right: "30px", bottom: "30px", left: "30px" } as const;
const FIT_WITH_DOCK = { ...FIT, right: "340px" } as const;

const NARROW = "(max-width: 820px)";
const onMedia = (cb: () => void) => {
  const q = window.matchMedia(NARROW);
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
};

/** True on phone-sized screens, where the details box starts closed. */
function useNarrow() {
  return useSyncExternalStore(onMedia, () => window.matchMedia(NARROW).matches, () => false);
}

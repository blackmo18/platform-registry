"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { homeFilterView, saveLayout } from "@/app/actions";
import type { GraphNode } from "@/core/graph/types";
import { openChain, wayTo } from "@/core/layout/chain";
import { closedWith, foldsOf, type Folds } from "@/core/layout/folds";
import { homeUrl, type HomeFilter } from "@/core/home-filter";
import { applyPins, fingerprintOfLayout, type Pins } from "@/core/layout/pins";
import { layoutFeatureTree } from "@/core/layout/tree";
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
import { flushDraftWrite, mergePins, readDraft, scheduleDraftWrite, type Draft } from "./state/layouts";
import { useUi } from "./state/ui";

/**
 * One page of the explorer: top bar, diagram, details box and side panel.
 * The page data comes from the server; the only client state is the URL hash (selection),
 * the layout draft (places and folds), the hovered card and UI preferences.
 */
export interface SavedLayout {
  pins: Pins;
  folds?: Folds;
  seen?: string[];
  fingerprint: string;
}

export function Explorer({ page: served, layout: servedLayout, shell }: { page: PageView; layout: SavedLayout | null; shell: Shell }) {
  const hash = useHash();
  const router = useRouter();
  const [hover, setHover] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState(0);
  const sideOpen = useUi((s) => s.sideOpen);
  const dockPref = useUi((s) => s.dockOpen);
  const setDock = useUi((s) => s.setDock);
  const showLabels = useUi((s) => s.showLabels);
  const setShowLabels = useUi((s) => s.setShowLabels);
  const locked = useUi((s) => s.locked);
  const setLocked = useUi((s) => s.setLocked);
  const narrow = useNarrow();

  useEffect(() => void useUi.persist.rehydrate(), []);

  // The page on screen: the one the server rendered, or one a platform filter swapped in (`showFilter`), so the diagram
  // stays mounted instead of being drawn again. A server render that brings another page replaces it.
  const [page, setPage] = useState(served);
  const [fromServer, setFromServer] = useState(served);
  // Layouts: the saved file (kept here after a save, so no re-render is needed) and this browser's draft.
  // The draft is unknown until the first client render, so the canvas waits for it and then draws pinned in one go.
  const [saved, setSaved] = useState(servedLayout);
  const [draft, setDraft] = useState<Draft | null | undefined>(undefined);
  if (fromServer !== served) {
    setFromServer(served);
    setPage(served);
    setSaved(servedLayout);
    setDraft(readDraft(served.key));
  }
  const [draftFailed, setDraftFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Read in a layout effect: it runs before the first paint, and localStorage cannot be read during the server render.
  useLayoutEffect(() => setDraft(readDraft(page.key)), [page.key]); // eslint-disable-line react-hooks/set-state-in-effect
  const latest = useRef(draft);
  useEffect(() => {
    latest.current = draft;
  }, [draft]);
  const onScreen = useRef(page.key);
  useEffect(() => {
    onScreen.current = page.key;
  }, [page.key]);
  useEffect(() => {
    const key = page.key;
    const leave = () => flushDraftWrite(key);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [page.key]);

  // What is folded: how the page starts, then the draft or the saved layout, then what a link opened (never kept by itself).
  const [linked, setLinked] = useState<ReadonlySet<string>>(() => new Set());
  const defaults = useMemo(() => page.tree?.process.folded ?? [...new Set(page.graph?.chain?.map((c) => c.parent))], [page.tree, page.graph]);
  const folds = draft ? draft.folds : saved?.folds;
  const closed = useMemo(() => new Set([...closedWith(defaults, folds)].filter((id) => !linked.has(id))), [defaults, folds, linked]);

  // A link to a card behind a folded platform or service opens the way to it, once per selection, so it can be folded again.
  const wanted = page.tree?.aliases[hash] ?? hash;
  const [reached, setReached] = useState("");
  if (wanted !== reached) {
    setReached(wanted);
    const way = cardsBefore(page, wanted);
    if (way.length) setLinked(new Set([...linked, ...way]));
  }

  /** Every node the page has with all branches open: what a layout was made from. */
  const allIds = useMemo(() => (page.tree ? layoutFeatureTree(page.tree, new Set()) : openChain(page.graph!, new Set())).nodes.map((n) => n.id), [page.tree, page.graph]);
  const allSet = useMemo(() => new Set(allIds), [allIds]);
  // What the page shows: the draft (Re-arrange: none), else the saved layout, else the automatic one.
  const active = draft ? (draft.auto ? null : draft.pins) : (saved?.pins ?? null);
  const seen = useMemo(() => new Set(draft ? draft.seen : saved?.seen), [draft, saved]);
  /** The card in front of each card behind a platform or service. */
  const behind = useMemo(() => new Map(page.tree ? Object.entries(page.tree.process.before) : page.graph?.chain?.map((c) => [c.node.id, c.parent])), [page.tree, page.graph]);
  const placed = useMemo(() => {
    const base = page.tree ? layoutFeatureTree(page.tree, closed) : openChain(page.graph!, closed);
    return applyPins(base, active, seen.size ? seen : undefined, behind);
  }, [page.tree, page.graph, closed, active, seen, behind]);
  const graph = placed.graph;

  const keepDraft = useCallback(
    (next: Draft | null) => {
      setDraft(next);
      scheduleDraftWrite(page.key, next, setDraftFailed);
    },
    [page.key],
  );
  const base = saved?.fingerprint ?? null;
  /** A drop: pin every box as it is now, on top of what was pinned before, and keep what is folded. */
  const onMoved = useCallback(
    (snapshot: Pins) => {
      keepDraft({ pins: mergePins(active, snapshot, allSet), folds: foldsOf(defaults, closed, allSet), seen: allIds, base: draft ? draft.base : base });
    },
    [active, draft, base, defaults, closed, allSet, allIds, keepDraft],
  );
  /** Folding or opening a card is part of the layout too. Back at what is saved, there is no draft. */
  const toggleFold = (id: string) => {
    const next = new Set(closed);
    if (!next.delete(id)) next.add(id);
    setLinked((l) => new Set([...l].filter((x) => x !== id)));
    const pins = active ?? {};
    const changed = foldsOf(defaults, next, allSet);
    const auto = !Object.keys(pins).length;
    const same = auto && !changed ? !saved : !!saved && fingerprintOfLayout(pins, changed) === saved.fingerprint;
    keepDraft(same ? null : { pins, folds: changed, seen: active && seen.size ? [...seen] : allIds, ...(auto ? { auto: true } : {}), base: draft ? draft.base : base });
  };
  const rearrange = () => {
    keepDraft({ pins: {}, folds: foldsOf(defaults, closed, allSet), seen: allIds, auto: true, base: draft ? draft.base : base });
    setResetNonce((n) => n + 1);
  };
  const discard = () => keepDraft(null);
  const save = async () => {
    if (!draft) return;
    const sent = draft;
    // Nothing moved and nothing opened or folded: there is no layout to keep, so the file goes.
    const pins = sent.auto && !sent.folds ? null : sent.pins;
    setSaving(true);
    setSaveError(null);
    const r = await saveLayout(page.key, pins, sent.seen, sent.folds).catch(() => ({ ok: false as const, reason: "Could not reach the server" }));
    setSaving(false);
    if (!r.ok) return setSaveError(r.reason);
    // The view was changed by a platform filter while saving: the file is now this page's saved layout, so its draft is done.
    if (onScreen.current !== page.key) return void scheduleDraftWrite(page.key, null, setDraftFailed);
    setSaved(pins ? { pins, folds: sent.folds, seen: sent.seen, fingerprint: r.fingerprint ?? fingerprintOfLayout(pins, sent.folds) } : null);
    // Only clear the draft if nothing was dragged while the save ran.
    setDraft((d) => (d === sent ? null : d));
    if (latest.current === sent) scheduleDraftWrite(page.key, null, setDraftFailed);
  };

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
            return { id: other, out: e.source === selected, name: graph.nodes.find((n) => n.id === other)?.data.label ?? other, label: e.detail ?? e.label };
          })
      : [];

  const onNode = (n: GraphNode, fold: boolean) => {
    if (fold && n.data.count != null) {
      // Folding a platform or service away from under the selected card selects it instead.
      if (selected && cardsBefore(page, selected).includes(n.id)) setHash(n.id);
      toggleFold(n.id);
      return;
    }
    setHash(n.id);
  };

  /**
   * A platform filter change: the landing page for it is read without a navigation and swapped in, so nothing is drawn
   * again from nothing. The choice still goes in the URL (Back undoes it). Only the latest choice is shown if several come quickly.
   */
  const [busy, startFilter] = useTransition();
  const askedFilter = useRef(0);
  const showFilter = (next: HomeFilter | null) => {
    const url = homeUrl(next);
    const id = ++askedFilter.current;
    startFilter(async () => {
      const view = await homeFilterView(next).catch(() => null);
      if (id !== askedFilter.current) return;
      // Could not be read here: the page is loaded the ordinary way.
      if (!view) return void router.push(url);
      window.history.pushState(null, "", url);
      setHash(null);
      setHover(null);
      setLinked(new Set());
      setPage(view.page);
      setSaved(view.layout);
      setDraft(readDraft(view.page.key));
    });
  };

  const dockOpen = dockPref ?? !narrow;
  return (
    <div className="app">
      <TopBar crumbs={page.crumbs} filter={page.filter} onFilter={showFilter} busy={busy} shell={shell} />
      <div className={cx("main", !sideOpen && "sc")}>
        <div className="canvas" data-view={page.view}>
          <Legend variants={page.legend} />
          {draft !== undefined && <Canvas graph={graph} scene={page.key} onMoved={onMoved} showLabels={showLabels} locked={locked} onLock={() => setLocked(!locked)} resetNonce={resetNonce} onNode={onNode} onPane={() => setHash(null)} fitPadding={dockOpen && !narrow ? FIT_WITH_DOCK : FIT} />}
          <p className="canvas-hint">{page.hint}</p>
          <DetailsDock
            info={info}
            nodeId={selected}
            open={dockOpen}
            onToggle={() => setDock(!dockOpen)}
            connections={connections}
            onClear={() => setHash(null)}
            onRearrange={rearrange}
            layout={{ draft: draft ?? null, saved: !!saved, changed: !!draft && draft.base !== base, added: placed.added.length, failed: draftFailed, saving, error: saveError, onSave: save, onDiscard: discard }}
            labels={graph.routed ? { shown: showLabels, onChange: setShowLabels } : undefined}
          />
        </div>
        <SidePanel lists={page.lists} selected={selected} onSelect={setHash} onHover={setHover} />
      </div>
    </div>
  );
}

/** The platform and service cards in front of a card on a feature or service page: they must be open for it to show. */
function cardsBefore({ tree, graph }: PageView, id: string) {
  if (!tree) return wayTo(graph?.chain, id);
  const up: string[] = [];
  for (let p = tree.process.before[id]; p; p = tree.process.before[p]) up.push(p);
  return up;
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

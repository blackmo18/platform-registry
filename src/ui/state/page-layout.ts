"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { applyPins, fingerprintOfPins, type Pins } from "@/core/layout/pins";
import { layoutFeatureTree } from "@/core/layout/tree";
import type { PageView } from "@/core/page";
import { flushDraftWrite, mergePins, readDraft, scheduleDraftWrite, type Draft } from "./layouts";

export interface SavedLayout {
  pins: Pins;
  seen?: string[];
  fingerprint: string;
}

/** The server action that writes a page's layout file, or deletes it when `pins` is null. */
export type SaveLayout = (key: string, pins: Pins | null, seen: string[]) => Promise<{ ok: true; fingerprint: string | null } | { ok: false; reason: string }>;

/**
 * Where a page's boxes are: the browser's draft, else the saved file, else the automatic layout, applied to
 * the page's graph with the `closed` branches folded. Also what the layout bar shows and does.
 */
export function usePageLayout(page: PageView, layout: SavedLayout | null, closed: ReadonlySet<string>, saveAction: SaveLayout) {
  const [resetNonce, setResetNonce] = useState(0);
  // The saved file (kept here after a save, so no re-render is needed) and this browser's draft.
  // The draft is unknown until the first client render, so the canvas waits for it and then draws pinned in one go.
  const [saved, setSaved] = useState(layout);
  const [draft, setDraft] = useState<Draft | null | undefined>(undefined);
  const [draftFailed, setDraftFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Read in a layout effect: it runs before the first paint, and localStorage cannot be read during the server render.
  useLayoutEffect(() => setDraft(readDraft(page.key)), [page.key]); // eslint-disable-line react-hooks/set-state-in-effect
  const latest = useRef(draft);
  useEffect(() => {
    latest.current = draft;
  }, [draft]);
  useEffect(() => {
    const key = page.key;
    const leave = () => flushDraftWrite(key);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [page.key]);

  /** Every node the page has with all branches open: what a layout was made from. */
  const allIds = useMemo(() => (page.tree ? layoutFeatureTree(page.tree, new Set()) : page.graph!).nodes.map((n) => n.id), [page.tree, page.graph]);
  const allSet = useMemo(() => new Set(allIds), [allIds]);
  // What the page shows: the draft (Re-arrange: none), else the saved layout, else the automatic one.
  const active = draft ? (draft.auto ? null : draft.pins) : (saved?.pins ?? null);
  const seen = useMemo(() => new Set(draft ? draft.seen : saved?.seen), [draft, saved]);
  const placed = useMemo(() => {
    const base = page.tree ? layoutFeatureTree(page.tree, closed) : page.graph!;
    return applyPins(base, active, seen.size ? seen : undefined);
  }, [page.tree, page.graph, closed, active, seen]);
  const graph = placed.graph;

  const keepDraft = useCallback(
    (next: Draft | null) => {
      setDraft(next);
      scheduleDraftWrite(page.key, next, setDraftFailed);
    },
    [page.key],
  );
  const base = saved?.fingerprint ?? null;
  /** A drop: pin every box as it is now, on top of what was pinned before. */
  const onMoved = useCallback(
    (snapshot: Pins) => {
      keepDraft({ pins: mergePins(active, snapshot, allSet), seen: allIds, base: draft ? draft.base : base });
    },
    [active, draft, base, allSet, allIds, keepDraft],
  );
  const rearrange = () => {
    keepDraft({ pins: {}, seen: allIds, auto: true, base: draft ? draft.base : base });
    setResetNonce((n) => n + 1);
  };
  const discard = () => keepDraft(null);
  const save = async () => {
    if (!draft) return;
    const sent = draft;
    const pins = sent.auto ? null : sent.pins;
    setSaving(true);
    setSaveError(null);
    const r = await saveAction(page.key, pins, sent.seen).catch(() => ({ ok: false as const, reason: "Could not reach the server" }));
    setSaving(false);
    if (!r.ok) return setSaveError(r.reason);
    setSaved(pins ? { pins, seen: sent.seen, fingerprint: r.fingerprint ?? fingerprintOfPins(pins) } : null);
    // Only clear the draft if nothing was dragged while the save ran.
    setDraft((d) => (d === sent ? null : d));
    if (latest.current === sent) scheduleDraftWrite(page.key, null, setDraftFailed);
  };

  return {
    graph,
    /** The draft is not read yet, so there is nothing to draw. */
    waiting: draft === undefined,
    /** Changes with each Re-arrange. */
    resetNonce,
    onMoved,
    rearrange,
    layout: { draft: draft ?? null, saved: !!saved, changed: !!draft && draft.base !== base, added: placed.added.length, failed: draftFailed, saving, error: saveError, onSave: save, onDiscard: discard },
  };
}

"use client";
import { UiIcon } from "../icons";
import type { Draft } from "../state/layouts";

export interface LayoutBarProps {
  draft: Draft | null;
  /** A layout file is in use for this page. */
  saved: boolean;
  /** The saved layout changed since the draft was started. */
  changed: boolean;
  /** Boxes placed automatically because they are new since the layout was made. */
  added: number;
  /** The browser refused to keep the draft. */
  failed: boolean;
  saving: boolean;
  error: string | null;
  onRearrange: () => void;
  onSave: () => void;
  onDiscard: () => void;
}

const CAN_SAVE = process.env.NODE_ENV === "development";

/**
 * Says which layer of the layout the page shows (automatic, a draft kept in this browser, or the saved
 * file) and offers the next step. Moves are a draft until Save writes `layouts/<page>.json`.
 */
export function LayoutBar({ draft, saved, changed, added, failed, saving, error, onRearrange, onSave, onDiscard }: LayoutBarProps) {
  // A draft of the automatic layout with no file to remove has nothing to save.
  const canSave = !!draft && (!draft.auto || saved);
  return (
    <div className="lbar" data-testid="layout-bar">
      <div className="lrow">
        {draft ? (
          <span className="lstate" data-testid="layout-state" data-state="draft">
            <UiIcon name="dot" /> Draft · saved in this browser
          </span>
        ) : saved ? (
          <span className="lstate" data-testid="layout-state" data-state="saved">
            <UiIcon name="check" /> Saved layout
          </span>
        ) : null}
        <button type="button" className="btn rearr" data-testid="layout-rearrange" onClick={onRearrange}>
          <UiIcon name="rearrange" /> Re-arrange
        </button>
      </div>
      {draft && (
        <div className="lrow">
          {canSave && (
            <button type="button" className="btn rearr" data-testid="layout-save" disabled={!CAN_SAVE || saving} title={CAN_SAVE ? undefined : "Saving needs npm run dev"} onClick={onSave}>
              {saving ? "Saving…" : "Save layout"}
            </button>
          )}
          <button type="button" className="btn rearr" data-testid="layout-discard" disabled={saving} onClick={onDiscard}>
            Discard
          </button>
        </div>
      )}
      {draft?.auto && saved && <p className="lnote" data-testid="layout-note-remove">Save to remove the saved layout</p>}
      {added > 0 && (
        <p className="lnote" data-testid="layout-note-added">
          {added} new {added === 1 ? "box" : "boxes"} placed automatically ·{" "}
          <button type="button" className="llink" onClick={onRearrange}>Re-arrange</button>
        </p>
      )}
      {changed && (
        <p className="lnote" data-testid="layout-note-changed">
          The saved layout changed since this draft ·{" "}
          <button type="button" className="llink" onClick={onDiscard}>Discard</button>
        </p>
      )}
      {failed && <p className="lnote warn" data-testid="layout-note-failed" role="alert">Couldn&apos;t keep the draft in this browser</p>}
      {error && <p className="lnote warn" data-testid="layout-note-error" role="alert">{error}</p>}
    </div>
  );
}

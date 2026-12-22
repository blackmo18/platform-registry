"use client";
import type { CSSProperties } from "react";
import { useSyncExternalStore } from "react";
import { KINDS, type Variant } from "@/core/kinds";
import type { Ladder, Mode, Named, Ref } from "@/core/graph/views/dataflow-text";
import { HashLink } from "./HashLink";

/** Ladder or table: a reading preference, the same for every card, kept in this browser only. */
type View = "ladder" | "table";
const KEY = "platform-registry-how-view";
const EVENT = "platform-registry-how-view";
const read = (): View => {
  try {
    return localStorage.getItem(KEY) === "table" ? "table" : "ladder";
  } catch {
    return "ladder";
  }
};
const subscribe = (on: () => void) => {
  window.addEventListener(EVENT, on);
  window.addEventListener("storage", on);
  return () => {
    window.removeEventListener(EVENT, on);
    window.removeEventListener("storage", on);
  };
};
function useView(): [View, (v: View) => void] {
  const view = useSyncExternalStore(subscribe, read, () => "ladder" as View);
  const set = (v: View) => {
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* a private window: the choice lasts until reload */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [view, set];
}

const kindVar = (kind?: string) => ({ "--k": kind && kind in KINDS ? `var(${KINDS[kind as Variant].color})` : "var(--mute)" }) as CSSProperties;
const kindColor = (kind?: string): CSSProperties | undefined => (kind && kind in KINDS ? { color: `var(${KINDS[kind as Variant].color})` } : undefined);

function RefLink({ r }: { r: Ref }) {
  return r.href ? <HashLink className="lref" href={r.href}>{r.label}</HashLink> : <span className="lref">{r.label}</span>;
}

function Refs({ refs, before }: { refs: Ref[]; before: string }) {
  if (!refs.length) return null;
  return (
    <span className="lmute">
      {" "}{before}{" "}
      {refs.map((r, i) => (
        <span key={r.label}>{i ? ", " : ""}<RefLink r={r} /></span>
      ))}
    </span>
  );
}

function Names({ names }: { names: Named[] }) {
  return (
    <>
      {names.map((n, i) => (
        <span key={n.name}>
          {i ? ", " : ""}
          <span className="mono" style={kindColor(n.kind)}>{n.name}</span>
          {n.note && <span className="lmute"> {n.note}</span>}
        </span>
      ))}
    </>
  );
}

/** The mark of how a call or step runs: a dot waits for the answer, the async icon goes on. */
function Mark({ mode }: { mode: Mode | "io" }) {
  if (mode === "async")
    return (
      <svg className="lai" width="14" height="14" viewBox="0 0 16 16" role="img" aria-label="async: goes on without waiting">
        <title>Async: goes on without waiting, nothing comes back</title>
        <path d="M1.5 3H14.5 M12 1 14.5 3 12 5 M3.5 5.4v.8 M3.5 8.4v.8 M3.5 11.5a1.5 1.5 0 0 0 1.5 1.5h.4 M7.6 13h1.1 M10.9 13h1.1 M12 11 14.5 13 12 15" />
      </svg>
    );
  return <span className={mode === "io" ? "ldot io" : "ldot"} role="img" aria-label={mode === "io" ? undefined : "sync: waits for the answer"} />;
}

function Row({ label, mode, kind, children }: { label?: string; mode: Mode | "io"; kind?: string; children: React.ReactNode }) {
  return (
    <div className="lr" style={kindVar(kind)}>
      <div className="ll">{label}</div>
      <div className="lrail"><Mark mode={mode} /></div>
      <div className="lc">{children}</div>
    </div>
  );
}

function InRow({ l }: { l: Ladder }) {
  if (!l.in.names.length && !l.in.from.length) return null;
  return (
    <Row label="In" mode="io">
      {l.in.names.length ? <Names names={l.in.names} /> : <span className="lmute">nothing</span>}
      <Refs refs={l.in.from} before="from" />
      {l.in.note && <span className="lmute"> {l.in.note}</span>}
    </Row>
  );
}

function OutRow({ l }: { l: Ladder }) {
  if (!l.out.names.length && !l.out.note) return null;
  return (
    <Row label="Out" mode="io">
      <Names names={l.out.names} />
      <Refs refs={l.out.to} before="back to" />
      {l.out.note && <span className="lmute">{l.out.names.length ? " " : ""}{l.out.note}</span>}
    </Row>
  );
}

function Steps({ l }: { l: Ladder }) {
  if (!l.steps?.length) return null;
  const rows = l.steps.map((st, i) => (
    <Row key={st.ref.label} label={i ? undefined : "Steps"} mode={st.mode} kind={st.kind}>
      <b><RefLink r={st.ref} /></b>
      {(st.takes.length > 0 || st.makes.length > 0) && (
        <div className="lio">
          <Names names={st.takes} /> → {st.makes.length ? <Names names={st.makes} /> : <span className="lmute">nothing new</span>}
        </div>
      )}
    </Row>
  ));
  if (!l.parallel) return <>{rows}</>;
  // Side by side: one tinted block, so the steps read as one stage the group waits on.
  return (
    <div className="lr lpar-wrap">
      <div className="ll">Steps</div>
      <div className="lpar" role="group" aria-label="These steps run side by side; the group waits for all">
        <div className="lparh">Side by side</div>
        {rows}
      </div>
    </div>
  );
}

function Calls({ l }: { l: Ladder }) {
  return (
    <>
      {l.calls?.map((c, i) => (
        <Row key={`${c.target.label}-${i}`} label={i ? undefined : "Calls"} mode={c.mode} kind={l.kind}>
          <b><RefLink r={c.target} /></b>
          <span className="lmute"> · {c.effect}{c.as ? " · as " : ""}</span>
          {c.as && <code>{c.as}</code>}
        </Row>
      ))}
    </>
  );
}

function LadderView({ l }: { l: Ladder }) {
  return (
    <div className="lad" data-testid="ladder">
      <InRow l={l} />
      <Steps l={l} />
      <Calls l={l} />
      <OutRow l={l} />
    </div>
  );
}

function TableView({ l }: { l: Ladder }) {
  const inCell = (
    <>
      <Names names={l.in.names} />
      <Refs refs={l.in.from} before="from" />
      {l.in.note && <span className="lmute"> {l.in.note}</span>}
    </>
  );
  const outCell = (
    <>
      <Names names={l.out.names} />
      <Refs refs={l.out.to} before="back to" />
      {l.out.note && <span className="lmute"> {l.out.note}</span>}
    </>
  );
  if (l.steps?.length)
    return (
      <table className="ltb" data-testid="flow-table">
        <thead>
          <tr><th>Step</th><th>Takes</th><th>Makes</th></tr>
        </thead>
        <tbody>
          <tr><td className="lmute">In</td><td colSpan={2}>{inCell}</td></tr>
          {l.steps.map((st) => (
            <tr key={st.ref.label} className={l.parallel ? "lpar-r" : undefined} style={kindVar(st.kind)}>
              <td><span className="lmk"><Mark mode={st.mode} /></span><RefLink r={st.ref} /></td>
              <td><Names names={st.takes} /></td>
              <td><Names names={st.makes} /></td>
            </tr>
          ))}
          <tr><td className="lmute">Out</td><td colSpan={2}>{outCell}</td></tr>
        </tbody>
      </table>
    );
  return (
    <table className="ltb" data-testid="flow-table">
      <tbody>
        <tr><td className="lmute">In</td><td>{inCell}</td></tr>
        {!!l.calls?.length && (
          <tr>
            <td className="lmute">Calls</td>
            <td>
              {l.calls.map((c, i) => (
                <div key={`${c.target.label}-${i}`} className="lcr" style={kindVar(l.kind)}>
                  <span className="lmk"><Mark mode={c.mode} /></span>
                  <RefLink r={c.target} />
                  <span className="lmute">{"\u00a0· "}{c.effect}{c.as ? " · as\u00a0" : ""}</span>
                  {c.as && <code>{c.as}</code>}
                </div>
              ))}
            </td>
          </tr>
        )}
        {(l.out.names.length > 0 || l.out.note) && <tr><td className="lmute">Out</td><td>{outCell}</td></tr>}
      </tbody>
    </table>
  );
}

/** Where it goes next: one row per arm, tried top to bottom. The same in both views. */
export function NextTable({ l }: { l: Ladder }) {
  if (!l.next && !l.comesFrom.length) return null;
  return (
    <div className="hsec" data-testid="next">
      <h3>Next</h3>
      {l.next && (
        <table className="ltb nx">
          <thead>
            <tr>
              <th>When{l.next.on ? <> <code>{l.next.on}</code> answers</> : ""}</th>
              <th>Goes to</th>
            </tr>
          </thead>
          <tbody>
            {l.next.arms.map((a, i) => (
              <tr key={i}>
                <td className={a.when === "otherwise" || a.when === "always" ? "lmute" : "mono"}>{a.when}</td>
                <td>
                  <RefLink r={a.to} />
                  {a.inOrder && <span className="lmute"> · next in order</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!!l.comesFrom.length && (
        <p className="lfrom">
          Comes from ← {l.comesFrom.map((r, i) => <span key={r.label}>{i ? ", " : ""}<RefLink r={r} /></span>)}
        </p>
      )}
    </div>
  );
}

/** "How it works": the ladder (or its table), with its chips. Falls back to the sentence without a ladder. */
export function HowItWorks({ how, ladder }: { how?: string; ladder?: Ladder }) {
  const [view, setView] = useView();
  if (!ladder)
    return how ? (
      <div className="how" data-testid="how">
        <h3>How it works</h3>
        <p>{how}</p>
      </div>
    ) : null;
  return (
    <div className="hsec how2" data-testid="how">
      <div className="hhead">
        <h3>How it works</h3>
        <div className="seg" role="group" aria-label="Show as">
          <button type="button" aria-pressed={view === "ladder"} onClick={() => setView("ladder")}>Ladder</button>
          <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
        </div>
      </div>
      {!!ladder.chips.length && (
        <div className="lchips">
          {ladder.chips.map((c) => <span key={c.text} className={`lchip ${c.tone}`}>{c.text}</span>)}
        </div>
      )}
      {view === "table" ? <TableView l={ladder} /> : <LadderView l={ladder} />}
      {how && <p className="vh">{how}</p>}
    </div>
  );
}

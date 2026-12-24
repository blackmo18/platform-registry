"use client";
import { KINDS } from "@/core/kinds";
import type { Info } from "@/core/graph/types";
import { Fragment, useState } from "react";
import { HashLink } from "./HashLink";
import { DraftTag } from "../icons";
import { HowItWorks, NextTable } from "./HowItWorks";

/** A command or snippet to run or paste, with Copy. The app never writes files itself. */
function Command({ label, text, note }: NonNullable<Info["command"]>) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="cmd" data-testid="command">
      <h3>{label}</h3>
      <pre>{text}</pre>
      {note && <p className="cmdn">{note}</p>}
      <button type="button" className="btn" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

function InfoTable({ head, rows, lead }: NonNullable<Info["table"]>) {
  const skip = lead ? 1 : 0;
  return (
    <table className="wrap">
      <thead>
        <tr>{head.slice(skip).map((c) => <th key={c}>{c}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <Fragment key={i}>
            {lead && <tr className="lead"><th scope="rowgroup" colSpan={head.length - 1}>{r[0]}</th></tr>}
            <tr>{r.slice(skip).map((c, j) => <td key={j} className={j || lead ? "" : "mono"}>{c}</td>)}</tr>
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

/** The body of the details box or an expanded card: description, rows, rules, mapping, a table, links. */
export function Detail({ info }: { info: Info }) {
  return (
    <section className="bare">
      {info.description && <p>{info.description}</p>}
      <HowItWorks how={info.how} ladder={info.ladder} />
      {info.ladder && <NextTable l={info.ladder} />}
      {info.warning && (
        <div className="warnbox" role="note" data-testid="warning">
          <p><b>Warning:</b> {info.warning.text}</p>
          <pre>{info.warning.fix}</pre>
        </div>
      )}
      {info.missing && (
        <div className="miss">
          {info.missing.expectedFile && (
            <p>
              Expected file <code>{info.missing.expectedFile}</code>
            </p>
          )}
          {info.missing.createCommand && (
            <p>
              Create it: <code>{info.missing.createCommand}</code>
            </p>
          )}
        </div>
      )}
      {info.command && <Command {...info.command} />}
      {!!info.rows?.length && (
        <dl className="kv">
          {info.rows.map(([k, v]) => (
            <div key={k} className="kvr">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!info.rules?.length && (
        <>
          <h3>Processing rules</h3>
          <ul className="rules">{info.rules.map((r) => <li key={r}>{r}</li>)}</ul>
        </>
      )}
      {!!info.map?.length && (
        <>
          <h3>Field mapping</h3>
          <table>
            <tbody>
              {info.map.map(([a, b]) => (
                <tr key={a + b}>
                  <td className="mono">{a}</td>
                  <td className="arrow">→</td>
                  <td className="mono">{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {info.table && !!info.table.rows.length && (
        <div className={info.ladder ? "hsec" : undefined}>
          <h3>{info.table.title}</h3>
          <InfoTable {...info.table} />
        </div>
      )}
      {!!info.code?.length && (
        <div className="hsec codes" data-testid="source-code">
          <h3>{info.code[0].planned ? "Source code (planned)" : "Source code"}</h3>
          <ul>
            {info.code.map((c) => (
              <li key={c.text}>{c.href ? <a href={c.href} target="_blank" rel="noreferrer"><code>{c.text}</code></a> : <code>{c.text}</code>}</li>
            ))}
          </ul>
        </div>
      )}
      {info.source && (
        <p className="src">
          Defined in <code>{info.source}</code>
        </p>
      )}
      {info.action && (
        <HashLink className="go" href={info.action.href}>
          {info.action.label} →
        </HashLink>
      )}
      {!!info.links?.length && (
        <div className="chips">
          {info.links.map((l) => (l.href ? <HashLink key={l.label} className="chip strong" href={l.href}>{l.label} →</HashLink> : <span key={l.label} className="chip">{l.label}</span>))}
        </div>
      )}
    </section>
  );
}

export function KindTag({ info }: { info: Info }) {
  return (
    <>
      <span className="tag" style={{ color: `var(${KINDS[info.variant].color})` }}>{info.tag ?? (KINDS[info.variant].label || "Branch")}</span>
      {info.draft && <DraftTag />}
    </>
  );
}

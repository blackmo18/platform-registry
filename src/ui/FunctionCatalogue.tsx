"use client";
import Link from "next/link";
import type { functionCatalogue } from "@/core/page";
import type { Shell } from "@/core/search";
import { KindIcon } from "./icons";
import { TopBar } from "./shell/TopBar";

type Catalogue = ReturnType<typeof functionCatalogue>;
type Fn = Catalogue["essential"][number];

/** /functions: every function in the architecture, essential ones first, then by owner. */
export function FunctionCatalogue({ catalogue, shell }: { catalogue: Catalogue; shell: Shell }) {
  return (
    <div className="app page">
      <TopBar crumbs={[{ label: "Platforms", href: "/" }, { label: "Functions", href: "/functions" }]} hint="Functions and libraries every team relies on" shell={shell} />
      <main className="doc">
        <h1>Functions</h1>
        <p className="mute">Shared code that features call. Essential functions are the ones everyone should know about.</p>
        {catalogue.essential.length > 0 && (
          <section>
            <h2>★ Essential</h2>
            <div className="grid">{catalogue.essential.map((f) => <FnCard key={f.key} f={f} />)}</div>
          </section>
        )}
        {catalogue.owners.map((o) => (
          <section key={o.id} id={o.id}>
            <h2>
              {o.href ? <Link href={o.href}>{o.title}</Link> : o.title} <span className="mono mute">{o.sub}</span>
            </h2>
            {o.info?.description && <p className="mute">{o.info.description}</p>}
            <div className="grid">{o.functions.map((f) => <FnCard key={f.key} f={f} />)}</div>
          </section>
        ))}
      </main>
    </div>
  );
}

function FnCard({ f }: { f: Fn }) {
  return (
    <Link href={f.href!} className={f.star ? "fn-card essential" : "fn-card"} style={{ "--k": "var(--c-function)" } as React.CSSProperties}>
      <span className="bk">
        <KindIcon variant="function" /> {f.star ? "Essential function ★" : "Function"}
      </span>
      <strong>{f.title}</strong>
      <span className="mono mute">{f.sub} · {f.owner}</span>
      {f.info.description && <span className="desc">{f.info.description}</span>}
      <span className="mute small">Used by {f.uses} step{f.uses === 1 ? "" : "s"}</span>
    </Link>
  );
}

"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { suggestionsFor, type Shell } from "@/core/search";
import { TopBar } from "./shell/TopBar";

/** A URL that names nothing in the architecture, with the closest pages that do exist. */
export function NotFoundView({ shell }: { shell: Shell }) {
  const pathname = usePathname();
  const hits = suggestionsFor(shell.search, pathname);
  return (
    <div className="app page">
      <TopBar crumbs={[{ label: "Platforms", href: "/" }]} shell={shell} />
      <main className="doc">
        <h1>Nothing at this address</h1>
        <p className="mute">
          <code>{pathname}</code> does not match any platform, service, feature or function in the architecture files.
        </p>
        <h2>Did you mean</h2>
        <ul className="sugg">
          {hits.map((h) => (
            <li key={h.href}>
              <Link href={h.href}>{h.label}</Link> <span className="mute">{h.sub}</span>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

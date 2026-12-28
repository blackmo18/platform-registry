import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Route } from "@/core/page";
import { readLayout } from "@/server/layouts";
import { getPage, getShell } from "@/server/registry";
import { Explorer } from "@/ui/Explorer";

/**
 * Renders the page for a route. Pages pass the route as a promise (built from `params`), and it is
 * read here, inside Suspense, so every link to a route shares one prefetched shell (instant navigation).
 */
export function RouteView({ route }: { route: Promise<Route> }) {
  return (
    <Suspense fallback={<LoadingView />}>
      <Resolved route={route} />
    </Suspense>
  );
}

async function Resolved({ route }: { route: Promise<Route> }) {
  const [page, shell] = await Promise.all([route.then(getPage), getShell()]);
  if (!page) notFound();
  // Read apart from the page (its own cache and tag), so saving a layout never re-runs the page layout.
  const layout = await readLayout(page.key);
  // The landing page keeps its diagram when a platform filter changes it in place (see <Explorer>); other pages start afresh.
  return <Explorer key={page.view === "home" ? "home" : page.key} page={page} layout={layout} shell={shell} />;
}

export function LoadingView() {
  return (
    <div className="app">
      <header className="top">
        <nav className="crumbs">
          <span className="crumb">Platforms</span>
        </nav>
      </header>
      <div className="main loading" aria-busy="true">
        <p className="wait">Loading diagram…</p>
      </div>
    </div>
  );
}

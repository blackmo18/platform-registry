import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import path from "node:path";
import { layoutGraph } from "@/core/layout/elk";
import { ArchitectureLoader, formatDiagnostic } from "@/core/model/load";
import { functionCatalogue, pageView, type PageView, type Route } from "@/core/page";
import { searchIndex, type Shell } from "@/core/search";

/**
 * The server's single entry point to the architecture. Every read is a cached function tagged
 * "architecture": rendering a page never re-reads YAML. A reload (dev watcher → server action)
 * expires the tag; the loader then re-parses only the files whose mtime changed.
 */
export const ARCHITECTURE_TAG = "architecture";
const root = process.env.ARCHITECTURE_DIR ? path.resolve(/* turbopackIgnore: true */ process.env.ARCHITECTURE_DIR) : path.join(process.cwd(), "architecture");
const loader = new ArchitectureLoader(root);

async function getModel() {
  "use cache";
  cacheLife("max");
  cacheTag(ARCHITECTURE_TAG);
  const { model, stats } = await loader.load({ keepLastGood: process.env.NODE_ENV === "production" });
  if (stats.parsed.length) console.info(`[registry] parsed ${stats.parsed.length} file(s), reused ${stats.reused}`);
  for (const d of model.diagnostics) if (d.severity === "error") console.warn(formatDiagnostic(d));
  return model;
}

/** A page, laid out and ready to draw; null when the route names nothing. */
export async function getPage(route: Route): Promise<PageView | null> {
  "use cache";
  cacheLife("max");
  cacheTag(ARCHITECTURE_TAG);
  const page = pageView(await getModel(), route);
  if (!page) return null;
  return page.graph ? { ...page, graph: await layoutGraph(page.graph) } : page;
}

/** What every page shares: the search index and the list of problems. */
export async function getShell(): Promise<Shell> {
  "use cache";
  cacheLife("max");
  cacheTag(ARCHITECTURE_TAG);
  const m = await getModel();
  return { search: searchIndex(m), problems: m.diagnostics.map((d) => ({ ...d, text: formatDiagnostic(d) })), stale: m.stale };
}

export async function getFunctionCatalogue() {
  "use cache";
  cacheLife("max");
  cacheTag(ARCHITECTURE_TAG);
  return functionCatalogue(await getModel());
}

/** Params for generateStaticParams: every page that exists now. */
export async function getParams() {
  "use cache";
  cacheLife("max");
  cacheTag(ARCHITECTURE_TAG);
  const m = await getModel();
  const all = Object.values(m.entities);
  const split = (a: string) => a.split("/");
  return {
    platforms: m.platforms.map((p) => ({ platformId: p })),
    services: all.filter((e) => e.kind === "service").map((e) => ({ platformId: split(e.address)[0], serviceId: split(e.address)[1] })),
    features: all.filter((e) => e.kind === "feature").map((e) => ({ platformId: split(e.address)[0], serviceId: split(e.address)[1], featureId: split(e.address)[2] })),
    serviceFunctions: all.filter((e) => e.kind === "function" && !e.address.startsWith("lib/")).map((e) => ({ platformId: split(e.address)[0], serviceId: split(e.address)[1], functionId: split(e.address)[3] })),
    libraryFunctions: all.filter((e) => e.kind === "function" && e.address.startsWith("lib/")).map((e) => ({ libraryId: split(e.address)[1], functionId: split(e.address)[2] })),
  };
}

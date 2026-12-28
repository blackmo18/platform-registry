import "server-only";
import SwaggerParser from "@apidevtools/swagger-parser";
import { existsSync } from "node:fs";
import { cacheLife, cacheTag } from "next/cache";
import path from "node:path";
import { scopeOf, type ScopeLevel } from "@/core/address";
import { layoutGraph } from "@/core/layout";
import { isHomeKey, parseHomeFilter } from "@/core/home-filter";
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

/** The landing page's route for a query: only platforms that exist, so any URL maps to a page that can be cached. */
export async function homeRoute(query: Record<string, string | string[] | undefined>): Promise<Route> {
  return { view: "home", filter: parseHomeFilter(query, (await getParams()).platforms.map((p) => p.platformId)) };
}

/** Whether a layout key names a page that exists: the landing page (filtered or not), or an entity that has its own page. */
export async function pageExists(key: string) {
  const m = await getModel();
  if (isHomeKey(key, m.platforms)) return true;
  const e = m.entities[key];
  return !!e && (e.kind === "platform" || e.kind === "service" || e.kind === "feature" || e.kind === "function");
}

/**
 * A service's OpenAPI contract as one document, for a feature's API reference page; null when the
 * feature is unknown or not in a contract. Only what the model knows is read, so the address cannot
 * name other files.
 */
export async function getApiDocument(platform: string, service: string, feature: string) {
  "use cache";
  cacheLife("max");
  cacheTag(ARCHITECTURE_TAG);
  const m = await getModel();
  const s = m.entities[`${platform}/${service}`];
  const p = m.entities[platform];
  const f = m.entities[`${platform}/${service}/${feature}`];
  if (s?.kind !== "service" || p?.kind !== "platform" || f?.kind !== "feature" || !f.entry.reference) return null;
  // The contract line the feature's entry is in: contracts/v<n>/.
  if (!f.entry.line || !/^v\d+$/.test(f.entry.line)) return null;
  const dir = path.join(/* turbopackIgnore: true */ root, "platforms", platform, "services", service, "contracts", f.entry.line);
  const file = ["yaml", "yml"].map((ext) => path.join(dir, `api.openapi.${ext}`)).find((f) => existsSync(f));
  if (!file) return null;
  try {
    const spec = (await SwaggerParser.bundle(file)) as unknown as Record<string, unknown>;
    return { platform: p.name, service: s.name, feature: f.name, spec };
  } catch (error) {
    // The problems list already names what is wrong with the contract.
    console.warn(`Could not read ${file}:`, error);
    return null;
  }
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
  /** Function addresses by where they live: null for functions directly in a service, else the library level. */
  const fns = (level: ScopeLevel | null) => all.filter((e) => e.kind === "function" && (scopeOf(e.address)?.level ?? null) === level).map((e) => e.address);
  return {
    platforms: m.platforms.map((p) => ({ platformId: p })),
    services: all.filter((e) => e.kind === "service").map((e) => ({ platformId: split(e.address)[0], serviceId: split(e.address)[1] })),
    features: all.filter((e) => e.kind === "feature").map((e) => ({ platformId: split(e.address)[0], serviceId: split(e.address)[1], featureId: split(e.address)[2] })),
    serviceFunctions: fns(null).map((a) => ({ platformId: split(a)[0], serviceId: split(a)[1], functionId: split(a)[3] })),
    libraryFunctions: fns("global").map((a) => ({ libraryId: split(a)[1], functionId: split(a)[2] })),
    platformLibraryFunctions: fns("platform").map((a) => ({ platformId: split(a)[0], libraryId: split(a)[2], functionId: split(a)[3] })),
    serviceLibraryFunctions: fns("service").map((a) => ({ platformId: split(a)[0], serviceId: split(a)[1], libraryId: split(a)[3], functionId: split(a)[4] })),
  };
}

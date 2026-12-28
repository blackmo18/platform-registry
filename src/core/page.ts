import { functionNameFor } from "./entry";
import { isDefaultLine, lineKey, lineName, linesTag, versionText } from "./versions";
import { addr, kindOf, platformOf, scopeOf, withoutVersion, type Address } from "./address";
import { nodeId } from "./graph/ids";
import { entryLine, FACING_LABEL, featureInfo, functionInfo, functionType, isServiceOnly, libraryInfo, platformInfo, serviceInfo, sourceOf } from "./graph/info";
import type { Graph, Info } from "./graph/types";
import { featureSpec, type FeatureSpec } from "./graph/views/feature";
import { functionGraph, functionSpec } from "./graph/views/function";
import { homeGraph } from "./graph/views/home";
import { filteredHomeGraph } from "./graph/views/home-filtered";
import { keyFunctions, platformGraph } from "./graph/views/platform";
import { serviceGraph } from "./graph/views/service";
import { homeKey, type HomeFilter } from "./home-filter";
import { LEGENDS, type Variant } from "./kinds";
import type { Entity, Feature, FunctionEntity, Library, Model, Platform, Service } from "./model/types";
import { numbered } from "./model/types";
import { urlOf } from "./urls";

/** The pages of the app. Each is one URL; the hash then selects a node on it. */
export type Route =
  /** `filter`: only some platforms, opened up to their services. */
  | { view: "home"; filter?: HomeFilter | null }
  | { view: "platform"; platform: string }
  | { view: "service"; platform: string; service: string }
  | { view: "feature"; platform: string; service: string; feature: string }
  | { view: "function"; owner: Address; fn: string }
  | { view: "functions" };

export type ViewKind = Exclude<Route["view"], "functions">;

/** A card in the side panel. Clicking its title selects `select`, or opens `href`. */
export interface SideCard {
  key: string;
  title: string;
  sub?: string;
  select?: string;
  href?: string;
  /** Node ids lit while the card is hovered (service page: what a feature touches). */
  hover?: string;
  star?: boolean;
  info: Info;
}
export interface SideList {
  title: string;
  cards: SideCard[];
}

/** Everything a page shows, as plain data: built and cached on the server, drawn on the client. */
export interface PageView {
  view: ViewKind;
  /** Changes when the page shows something else; resets selection and folds. */
  key: string;
  crumbs: { label: string; href: string }[];
  hint: string;
  legend: Variant[];
  /** Laid-out graph (dagre runs on the server). Absent on the feature page, whose tree is laid out in the browser. */
  graph?: Graph;
  tree?: FeatureSpec;
  overview: Info;
  /** Landing page only: every platform there is to pick, and what is picked now. */
  filter?: { options: { id: string; name: string }[]; current: HomeFilter | null };
  lists: SideList[];
}

const HINTS: Record<ViewKind, string> = {
  home: "Click a platform to read about it · open it from the details box",
  platform: "Drag boxes or whole groups · click a box to see its connections · round buttons open a platform or service",
  service: "Hover a feature on the right to see what it touches · round buttons open a platform or service",
  feature: "Moving lines show which step calls which dependency · round buttons open a platform or service · click any card for details",
  function: "Who calls this function, and what it takes and returns",
};

const get = <K extends Entity["kind"]>(m: Model, a: Address, kind: K) => {
  const e = m.entities[a];
  return e?.kind === kind ? (e as Extract<Entity, { kind: K }>) : null;
};

/** The warning on the page of a feature whose endpoint has no function. An archived line is a record, not to be edited. */
function noFunction(f: Feature): Info["warning"] {
  if (f.entry.fn || f.entry.missing || f.status === "archived") return undefined;
  return { text: "No entry function: the endpoint goes straight to the feature. Name the function that runs it, next to the endpoint.", fix: `entry:\n  fn: { name: ${functionNameFor(f.id)} }` };
}

function crumbsFor(m: Model, list: (Entity | null)[]) {
  return [{ label: "Platforms", href: "/" }, ...list.filter((e): e is Entity => !!e).map((e) => ({ label: e.name, href: urlOf(e.address) }))];
}

const serviceCard = (m: Model, s: Service, viewer: { platform?: string }): SideCard => ({
  key: s.address, title: s.name, sub: `${s.code ?? s.id} · ${FACING_LABEL[s.facing].toLowerCase()}`, select: nodeId.service(s.address), info: serviceInfo(m, s, viewer),
});
/** One card per feature, for the line its service loads; other lines show as a tag ("v2 · 2 versions"). */
const featureCard = (m: Model, f: Feature): SideCard => ({
  key: f.address, title: isDefaultLine(f.address) ? f.name : lineName(f), sub: [entryLine(f.entry), linesTag(f), f.status === "current" || f.status === "draft" ? "" : f.status].filter(Boolean).join(" · "), href: urlOf(f.address), hover: nodeId.feature(lineKey(f)),
  info: { ...featureInfo(m, f) },
});
/** The version switcher: every line of the feature, archived ones too, this one marked. */
const versionCards = (m: Model, f: Feature): SideCard[] =>
  f.versions.map((v) => {
    const line = m.entities[v.address] as Feature;
    return { key: v.address, title: `v${v.major}${v.address === f.address ? " (this page)" : ""}`, sub: versionText(v), href: urlOf(v.address), info: featureInfo(m, line) };
  });
const functionCard = (m: Model, fn: FunctionEntity): SideCard => ({
  key: fn.address, title: fn.name, sub: `${functionType(fn)}${fn.essential ? " · essential" : ""}`, href: urlOf(fn.address), star: fn.essential, info: functionInfo(m, fn),
});

/** The landing page with some platforms picked. The side panel lists each one's services, then the platforms they connect to. */
function filteredHome(m: Model, f: HomeFilter, filter: PageView["filter"]) {
  const g = filteredHomeGraph(m, f);
  const connected = g.nodes.filter((n) => n.data.variant === "platform" && n.data.faint);
  return {
    view: "home" as const, key: homeKey(f), crumbs: [{ label: "Platforms", href: "/" }], hint: "Lines go from service to service · click a box to see its connections", legend: LEGENDS.homeFiltered, graph: g, filter,
    overview: g.overview!,
    lists: [
      ...f.platforms.map((a) => {
        const p = m.entities[a] as Platform;
        return { title: p.name, cards: p.services.map((s) => serviceCard(m, m.entities[s] as Service, { platform: a })) };
      }),
      ...(connected.length ? [{ title: "Connected platforms", cards: connected.map((n) => ({ key: n.id, title: n.data.label, sub: n.data.sub, select: n.id, info: n.data.info })) }] : []),
    ],
  };
}

/** Builds the page for a route, or null when the route names something that does not exist. */
export function pageView(m: Model, r: Route): Omit<PageView, "graph"> & { graph?: Graph } | null {
  switch (r.view) {
    case "home": {
      const platforms = m.platforms.map((a) => m.entities[a] as Platform);
      const filter = { options: platforms.map((p) => ({ id: p.address, name: p.name })), current: r.filter ?? null };
      if (r.filter) return filteredHome(m, r.filter, filter);
      const g = homeGraph(m);
      return {
        view: "home", key: "home", crumbs: [{ label: "Platforms", href: "/" }], hint: HINTS.home, legend: LEGENDS.home, graph: g, filter,
        overview: g.overview ?? { variant: "platform", tag: "All platforms", title: "Landscape" },
        lists: [{
          title: "Platforms",
          cards: platforms.map((p) => {
            const n = g.nodes.find((x) => x.id === nodeId.platform(p.address));
            return { key: p.address, title: p.name, sub: `${p.code ?? p.id} · ${p.owner}`, select: nodeId.platform(p.address), info: n?.data.info ?? platformInfo(m, p) };
          }),
        }],
      };
    }
    case "platform": {
      const p = get(m, addr.platform(r.platform), "platform");
      if (!p) return null;
      const viewer = { platform: p.address };
      const g = platformGraph(m, p);
      const keyFns = keyFunctions(m, p);
      const own = g.nodes.find((x) => x.id === nodeId.platform(p.address));
      return {
        view: "platform", key: p.address, crumbs: crumbsFor(m, [p]), hint: HINTS.platform, legend: LEGENDS.platform, graph: g,
        overview: { ...(own?.data.info ?? platformInfo(m, p)), action: undefined },
        lists: [
          ...(keyFns.length ? [{ title: "Key functions", cards: keyFns.map((fn) => functionCard(m, fn)) }] : []),
          { title: "Services in this platform", cards: p.services.map((a) => serviceCard(m, m.entities[a] as Service, viewer)) },
        ],
      };
    }
    case "service": {
      const s = get(m, addr.service(r.platform, r.service), "service");
      if (!s) return null;
      const g = serviceGraph(m, s);
      const fns = s.functions.map((a) => m.entities[a] as FunctionEntity);
      // The lines the service loads; other lines are reached from a feature's Versions list.
      const features = s.features.filter(isDefaultLine);
      return {
        view: "service", key: s.address, crumbs: crumbsFor(m, [m.entities[s.platform], s]), hint: HINTS.service, legend: LEGENDS.service, graph: g,
        overview: { ...serviceInfo(m, s), action: undefined },
        lists: [
          { title: `Features (${features.length})`, cards: features.map((a) => featureCard(m, m.entities[a] as Feature)) },
          ...(fns.length ? [{ title: "Functions", cards: fns.map((fn) => functionCard(m, fn)) }] : []),
        ],
      };
    }
    case "feature": {
      const f = get(m, addr.feature(r.platform, r.service, r.feature), "feature");
      if (!f) return null;
      const s = m.entities[f.service] as Service;
      const tree = featureSpec(m, f);
      // Only here: an endpoint without fn is allowed, so check, the problems count and the other pages leave it out.
      const warning = noFunction(f);
      if (warning) tree.root.data = { ...tree.root.data, info: { ...tree.root.data.info!, warning } };
      return {
        view: "feature", key: f.address, crumbs: crumbsFor(m, [m.entities[f.platform], s, f]), hint: HINTS.feature, legend: LEGENDS.feature, tree,
        overview: { ...featureInfo(m, f), action: undefined, warning },
        lists: [
          ...(f.versions.length > 1 ? [{ title: `Versions (${f.versions.length})`, cards: versionCards(m, f) }] : []),
          { title: "Other features", cards: s.features.filter((a) => isDefaultLine(a) && a !== withoutVersion(f.address)).map((a) => featureCard(m, m.entities[a] as Feature)) },
        ],
      };
    }
    case "function": {
      const fn = get(m, kindOf(r.owner) === "library" ? addr.functionIn(r.owner, r.fn) : addr.serviceFunction(...(r.owner.split("/") as [string, string]), r.fn), "function");
      if (!fn) return null;
      const owner = m.entities[fn.owner];
      // Breadcrumbs follow the folders: platform → service → library → function, skipping levels that don't apply.
      const lib = owner?.kind === "library" ? (owner as Library) : null;
      const chain = owner?.kind === "service"
        ? [m.entities[(owner as Service).platform], owner, fn]
        : lib && lib.scope ? [m.entities[platformOf(lib.address)!], ...(lib.level === "service" ? [m.entities[lib.scope]] : []), lib, fn] : [fn];
      const siblings = (owner as Service | Library | undefined)?.functions.filter((a) => a !== fn.address).map((a) => m.entities[a] as FunctionEntity) ?? [];
      return {
        view: "function", key: fn.address,
        crumbs: lib && lib.level === "global" ? [{ label: "Platforms", href: "/" }, { label: "Functions", href: "/functions" }, { label: owner.name, href: urlOf(owner.address) }, { label: fn.name, href: urlOf(fn.address) }] : crumbsFor(m, chain),
        hint: HINTS.function, legend: fn.steps.length ? LEGENDS.feature : LEGENDS.function, ...(fn.steps.length ? { tree: functionSpec(m, fn) } : { graph: functionGraph(m, fn) }),
        overview: { ...functionInfo(m, fn), action: undefined },
        lists: [
          { title: `Used by (${fn.usedBy.length})`, cards: fn.usedBy.map((u) => {
            const f = m.entities[u.from] as Feature | FunctionEntity;
            const st = f.steps.find((x) => x.id === u.step);
            return { key: `${u.from}#${u.step}`, title: f.name, sub: `${f.kind === "function" ? "fn · " : ""}${st ? `step ${numbered(st)}` : "step"}`, href: `${urlOf(f.address)}#${nodeId.process(u.step)}`, info: f.kind === "function" ? functionInfo(m, f as FunctionEntity) : featureInfo(m, f as Feature) };
          }) },
          ...(siblings.length ? [{ title: `More from ${owner?.name}`, cards: siblings.map((x) => functionCard(m, x)) }] : []),
        ],
      };
    }
    default:
      return null;
  }
}

/**
 * The /functions catalogue: functions anyone may look up, essential ones first, grouped by owner.
 * Those of global libraries; platform and service libraries, and service functions, live on their own pages.
 */
export function functionCatalogue(m: Model) {
  // Functions of the library lines that are loaded by default; a pinned line's functions stay on its own page.
  const fns = Object.values(m.entities).filter((e): e is FunctionEntity => e.kind === "function" && isDefaultLine(e.address) && !isServiceOnly(e) && (scopeOf(e.address)?.level ?? "global") === "global");
  const byOwner = new Map<Address, FunctionEntity[]>();
  for (const fn of fns) byOwner.set(fn.owner, [...(byOwner.get(fn.owner) ?? []), fn]);
  const card = (fn: FunctionEntity) => ({ ...functionCard(m, fn), owner: m.entities[fn.owner]?.name ?? fn.owner, uses: fn.usedBy.length });
  return {
    essential: fns.filter((f) => f.essential).map(card),
    owners: [...byOwner].map(([a, list]) => {
      const o = m.entities[a];
      return {
        id: o?.kind === "library" ? nodeId.library(a) : nodeId.service(a), title: o?.name ?? a, sub: o?.kind === "library" ? (o as Library).module : "service functions",
        info: o?.kind === "library" ? libraryInfo(o as Library, m) : undefined, href: o?.kind === "service" ? urlOf(a) : undefined,
        functions: list.sort((x, y) => Number(y.essential) - Number(x.essential) || x.name.localeCompare(y.name)).map(card),
      };
    }),
  };
}

export { sourceOf };
export type { SearchEntry, Shell } from "./search";

import { nodeId } from "./graph/ids";
import type { Variant } from "./kinds";
import type { Diagnostic, Model } from "./model/types";
import { numbered } from "./model/types";
import { levelOf } from "./graph/info";
import { closest } from "./text";
import { urlOf } from "./urls";

/** What every page shares: the search index and the problems found while loading. */
export interface Shell {
  search: SearchEntry[];
  problems: (Diagnostic & { text: string })[];
  stale: boolean;
}

/** One entry of the ⌘K search. */
export interface SearchEntry {
  label: string;
  sub: string;
  variant: Variant;
  href: string;
  essential?: boolean;
}

export function searchIndex(m: Model): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const e of Object.values(m.entities)) {
    switch (e.kind) {
      case "platform": out.push({ label: e.name, sub: "Platform", variant: "platform", href: urlOf(e.address) }); break;
      case "service": out.push({ label: e.name, sub: `Service · ${m.entities[e.platform]?.name}`, variant: "service", href: urlOf(e.address) }); break;
      case "feature":
        out.push({ label: e.name, sub: `Feature · ${m.entities[e.service]?.name}`, variant: "feature", href: urlOf(e.address) });
        for (const st of e.steps) out.push({ label: numbered(st), sub: `Step · ${e.name}`, variant: st.kind, href: `${urlOf(e.address)}#${nodeId.process(st.id)}` });
        break;
      case "function": out.push({ label: e.name, sub: `Function · ${m.entities[e.owner]?.name}`, variant: "function", href: urlOf(e.address), essential: e.essential }); break;
      case "resource": out.push({ label: e.name, sub: `${e.type} · ${m.entities[e.platform]?.name}`, variant: e.type, href: urlOf(e.address) }); break;
      case "library": out.push({ label: e.name, sub: `Library · ${levelOf(m, e.address)}`, variant: "library", href: urlOf(e.address) }); break;
      case "client": out.push({ label: e.name, sub: "Client app", variant: "client", href: urlOf(e.address) }); break;
      case "event": out.push({ label: e.name, sub: `Event · ${m.entities[e.service]?.name}`, variant: "event", href: urlOf(e.address) }); break;
    }
  }
  return out;
}

/** For a URL that names nothing: the closest pages that do exist. */
export function suggestionsFor(index: SearchEntry[], path: string): SearchEntry[] {
  const pages = index.filter((e) => !e.href.includes("#"));
  const last = decodeURIComponent(path.split("/").filter(Boolean).pop() ?? "");
  const best = closest(last, pages.map((e) => e.href.split("/").pop() ?? ""));
  const hits = pages.filter((e) => best && e.href.endsWith(`/${best}`));
  return (hits.length ? hits : pages.filter((e) => e.variant === "platform")).slice(0, 6);
}


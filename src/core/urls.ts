import { kindOf, libraryOf, scopeOf, type Address } from "./address";
import { nodeId } from "./graph/ids";

/** A feature's operation in its service's API reference. The hash is the viewer's own deep link. */
export const apiReferenceUrl = (feature: Address, tag: string, operationId: string) =>
  `${urlOf(feature)}/api#/${encodeURIComponent(tag)}/${encodeURIComponent(operationId)}`;

/** The page for an address. Entities without a page of their own link to the page that shows them, with a hash. */
export function urlOf(a: Address): string {
  const p = a.split("/");
  switch (kindOf(a)) {
    case "platform": return `/platform/${p[0]}`;
    case "service": return `/platform/${p[0]}/service/${p[1]}`;
    case "feature": return `/platform/${p[0]}/service/${p[1]}/feature/${p[2]}`;
    case "function": {
      const lib = libraryOf(a);
      if (!lib) return `/platform/${p[0]}/service/${p[1]}/function/${p[3]}`;
      const sc = scopeOf(lib)!;
      if (sc.level === "global") return `/library/${p[1]}/function/${p[2]}`;
      if (sc.level === "platform") return `/platform/${p[0]}/library/${p[2]}/function/${p[3]}`;
      return `/platform/${p[0]}/service/${p[1]}/library/${p[3]}/function/${p[4]}`;
    }
    case "event": return `/platform/${p[0]}/service/${p[1]}#${nodeId.dep(a)}`;
    case "resource": return scopeOf(a)?.level === "service" ? `/platform/${p[0]}/service/${p[1]}#${nodeId.dep(a)}` : `/platform/${p[0]}#${nodeId.dep(a)}`;
    case "library": {
      const sc = scopeOf(a)!;
      if (sc.level === "global") return `/functions#${nodeId.library(a)}`;
      return `${sc.level === "platform" ? `/platform/${p[0]}` : `/platform/${p[0]}/service/${p[1]}`}#${nodeId.library(a)}`;
    }
    case "client": return `/#${nodeId.client(p[1])}`;
    default: return "/";
  }
}

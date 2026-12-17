import { kindOf, type Address } from "./address";
import { nodeId } from "./graph/ids";

/** The page for an address. Entities without a page of their own link to the page that shows them, with a hash. */
export function urlOf(a: Address): string {
  const p = a.split("/");
  switch (kindOf(a)) {
    case "platform": return `/platform/${p[0]}`;
    case "service": return `/platform/${p[0]}/service/${p[1]}`;
    case "feature": return `/platform/${p[0]}/service/${p[1]}/feature/${p[2]}`;
    case "function": return p[0] === "lib" ? `/library/${p[1]}/function/${p[2]}` : `/platform/${p[0]}/service/${p[1]}/function/${p[3]}`;
    case "event": return `/platform/${p[0]}/service/${p[1]}#${nodeId.dep(a)}`;
    case "resource": return `/platform/${p[0]}#${nodeId.dep(a)}`;
    case "library": return `/functions#${nodeId.library(a)}`;
    case "client": return `/#${nodeId.client(p[1])}`;
    default: return "/";
  }
}

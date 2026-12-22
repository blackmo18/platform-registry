import { codeText } from "../../src/core/code-ref";
import { isOwner, ownEntries, repoOfScope, targetOf } from "../../src/core/code-search";
import { ArchitectureLoader } from "../../src/core/model/load";
import { Checkout } from "./checkout";
import { verify } from "./verify";

/** The `code:` links of a feature line that aren't in the checkout yet. Without a checkout, only counts them. */
export async function unbuilt(root: string, address: string, repo?: string): Promise<{ missing: string[]; links: number }> {
  const { model: m } = await new ArchitectureLoader(root).load();
  const t = targetOf(m, address);
  if ("error" in t || t.owner.kind !== "feature") return { missing: [], links: 0 };
  const owner = t.owner.address;
  const scope = Object.values(m.entities).filter(isOwner).find((e) => e.address === (t.owner as { service: string }).service)!.address;
  const links = ownEntries(m, scope).filter((e) => e.owner === owner).reduce((n, e) => n + e.code.length, 0);
  if (!repo || !links) return { missing: [], links };
  const { checks } = verify(m, scope, new Checkout(repo, repoOfScope(m, scope)?.folder ?? ""), owner);
  return { missing: checks.filter((x) => x.state === "planned" || x.state === "broken").map((x) => `${x.entry.address}  ${codeText(x.ref)}  (${x.why})`), links };
}

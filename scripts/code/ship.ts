import { codeText } from "../../src/core/code-ref";
import { isOwner, ownEntries, repoOfScope, targetOf } from "../../src/core/code-search";
import { ArchitectureLoader } from "../../src/core/model/load";
import { Checkout } from "./checkout";
import type { Shape } from "./shape";
import { verify, type State } from "./verify";

/**
 * The code links of a feature line that aren't in the checkout yet. Without a checkout, only counts them.
 * `unsure` ones are named but not declared where they should be: worth a look, not proof that anything is missing.
 */
export async function unbuilt(root: string, address: string, repo?: string): Promise<{ missing: string[]; unsure: string[]; links: number }> {
  const { model: m } = await new ArchitectureLoader(root).load();
  const t = targetOf(m, address);
  if ("error" in t || t.owner.kind !== "feature") return { missing: [], unsure: [], links: 0 };
  const owner = t.owner.address;
  const scope = Object.values(m.entities).filter(isOwner).find((e) => e.address === (t.owner as { service: string }).service)!.address;
  const links = ownEntries(m, scope).filter((e) => e.owner === owner).reduce((n, e) => n + e.code.length, 0);
  if (!repo || !links) return { missing: [], unsure: [], links };
  const { checks, shape } = verify(m, scope, new Checkout(repo, repoOfScope(m, scope)?.folder ?? ""), owner);
  const say = (...states: State[]) => checks.filter((x) => states.includes(x.state)).map((x) => `${x.entry.address}  ${codeText(x.ref)}  (${x.why})`);
  const shaped = (...states: Shape["state"][]) => shape.filter((x) => states.includes(x.state)).map((x) => `${x.address}  ${x.what}  (${x.why})`);
  return { missing: [...say("planned", "broken"), ...shaped("planned", "broken")], unsure: [...say("unsure"), ...shaped("unsure")], links };
}

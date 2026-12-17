import type { Feature, FunctionEntity, Model } from "../../model/types";
import { urlOf } from "../../urls";
import { box, edge, edgeSet, nodeSet } from "../build";
import { nodeId } from "../ids";
import { featureInfo, infoOf } from "../info";
import type { Graph } from "../types";
import { functionNode } from "./shared";

/** One function: the steps that call it on the left, its signature and owner on the right. */
export function functionGraph(m: Model, fn: FunctionEntity): Graph {
  const nodes = nodeSet();
  const edges = edgeSet();
  const center = nodes.add({ ...functionNode(m, fn), data: { ...functionNode(m, fn).data, big: true } });

  for (const use of fn.usedBy) {
    const f = m.entities[use.feature] as Feature;
    const st = f.steps.find((s) => s.id === use.step);
    const id = nodes.add(box(`feature:${f.address}`, {
      variant: "feature", label: f.name, sub: `${m.entities[f.service]?.name} · step ${st?.number}. ${st?.label}`,
      info: { ...featureInfo(m, f), action: { label: "Open at this step", href: `${urlOf(f.address)}#${nodeId.process(use.step)}` } },
    }));
    const call = st?.calls.find((c) => c.to === fn.address);
    edges.add(edge(id, center, { label: call?.sends ?? "calls" }));
  }

  const owner = m.entities[fn.owner];
  if (owner) {
    const id = nodes.add(box(owner.kind === "library" ? nodeId.library(owner.address) : nodeId.service(owner.address), { variant: owner.kind === "library" ? "library" : "service", label: owner.name, sub: owner.kind === "library" ? owner.module : "owner", info: infoOf(m, owner) }));
    edges.add(edge(id, center, { label: "owns", quiet: true }));
  }
  const sig = fn.signature;
  const inId = nodes.add(box(nodeId.inputFields, { variant: "input", label: "Input", fields: sig.input, info: { variant: "input", title: "Input", table: { title: "Fields", head: ["Name", "Type", "Note"], rows: sig.input.map((f) => [f.name, f.type, f.rule ?? ""]) } } }));
  const outId = nodes.add(box(nodeId.outputFields, { variant: "output", label: sig.throws.length ? `Output · throws ${sig.throws.join(", ")}` : "Output", fields: sig.output, info: { variant: "output", title: "Output", rows: [["Throws", sig.throws.join(", ") || "—"]], table: { title: "Fields", head: ["Name", "Type", "Note"], rows: sig.output.map((f) => [f.name, f.type, f.rule ?? ""]) } } }));
  edges.add(edge(inId, center, { arrow: true }));
  edges.add(edge(center, outId, { arrow: true }));
  return { nodes: nodes.list(), edges: edges.list(), root: center, direction: "RIGHT" };
}

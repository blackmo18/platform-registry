import { platformOf } from "../../address";
import { emitsOf } from "../../model/effects";
import type { EntryPoint, Feature, FunctionEntity, Model } from "../../model/types";
import { numbered } from "../../model/types";
import { urlOf } from "../../urls";
import { box, edge, edgeSet, nodeSet } from "../build";
import { nodeId } from "../ids";
import { featureInfo, functionInfo, infoOf } from "../info";
import type { Graph } from "../types";
import { featureSpec, type FeatureSpec } from "./feature";
import { functionNode } from "./shared";

/** One function: the steps that call it on the left, its signature and owner on the right. */
export function functionGraph(m: Model, fn: FunctionEntity): Graph {
  const nodes = nodeSet();
  const edges = edgeSet();
  const center = nodes.add({ ...functionNode(m, fn), data: { ...functionNode(m, fn).data, big: true } });

  for (const use of fn.usedBy) {
    const f = m.entities[use.from] as Feature | FunctionEntity;
    const st = f.steps.find((s) => s.id === use.step);
    const isFn = f.kind === "function";
    const id = nodes.add(box(isFn ? nodeId.fn(f.address) : `feature:${f.address}`, {
      variant: isFn ? "function" : "feature", label: f.name, sub: `${isFn ? "fn" : m.entities[(f as Feature).service]?.name} · ${st ? `step ${numbered(st)}` : "step"}`,
      info: { ...(isFn ? functionInfo(m, f as FunctionEntity) : featureInfo(m, f as Feature)), action: { label: "Open at this step", href: `${urlOf(f.address)}#${nodeId.process(use.step)}` } },
    }));
    const call = st?.calls.find((c) => c.to === fn.address);
    edges.add(edge(id, center, { label: "calls", detail: call?.sends }));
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

/**
 * A function with a process, drawn like a feature: its signature on the left (parameters, returns,
 * throws, emits), its steps on the right with the cards they use. The feature tree is reused as is.
 */
export function functionSpec(m: Model, fn: FunctionEntity): FeatureSpec {
  const sig = fn.signature;
  const entry: EntryPoint = {
    protocol: "http", ref: fn.id, label: `${fn.name}(${sig.input.map((x) => x.name).join(", ")})`, badge: "Function",
    rows: fn.visibility ? [["Visibility", fn.visibility]] : [], input: sig.input, output: sig.output, errors: sig.throws.map((t) => [t, ""]),
    inputTitle: "Parameters", outputTitle: "Returns", contractNote: "From the function's signature.", source: fn.source, reply: "response", repeats: false, outcome: [],
  };
  const holder = {
    kind: "feature", id: fn.id, name: fn.name, address: fn.address, version: fn.version, description: fn.description, source: fn.source,
    platform: platformOf(fn.address)!, service: fn.owner, entry, input: sig.input, output: sig.output,
    steps: fn.steps, groups: fn.groups, flow: fn.flow, dataflow: fn.dataflow, emits: emitsOf(fn.steps, entry, m.entities),
  } as unknown as Feature;
  const spec = featureSpec(m, holder);
  // A function has no endpoint: its parameters, returns, throws and side effects hang straight off Signature,
  // and what the endpoint box said (visibility, where it is written, what it throws) moves onto the folder.
  const sigBranch = spec.left.find((b) => b.id === nodeId.api);
  const rootId = spec.root.id;
  const focus = { ...spec.focus };
  if (sigBranch) {
    const endpoint = sigBranch.kids.find((k) => k.id === nodeId.apiEndpoint);
    const contract = (endpoint?.kids ?? []).map((k) => ({ id: k.id, data: k.data }));
    if (endpoint) sigBranch.kids = [...contract, ...sigBranch.kids.filter((k) => k !== endpoint)];
    sigBranch.data = {
      ...sigBranch.data, label: "Signature", count: sigBranch.kids.length,
      info: {
        ...sigBranch.data.info, variant: "branch", title: "Signature", tag: "Function",
        description: `${entry.label}. ${entry.contractNote}`, source: endpoint?.data.info?.source, rows: entry.rows,
        table: sig.throws.length ? { title: "Throws", head: ["Code", "When"], rows: entry.errors } : undefined,
      },
    };
    delete focus[nodeId.apiEndpoint];
    for (const [k, v] of Object.entries(focus)) focus[k] = v.filter((id) => id !== nodeId.apiEndpoint);
    focus[nodeId.api] = [rootId, nodeId.api, ...contract.map((k) => k.id)];
    for (const k of contract) focus[k.id] = [rootId, nodeId.api, k.id];
  }
  return { ...spec, focus, root: { id: rootId, data: { ...functionNode(m, fn).data, big: true } } };
}

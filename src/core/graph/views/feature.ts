import type { Feature, FunctionEntity, Model } from "../../model/types";
import { urlOf } from "../../urls";
import { nodeId } from "../ids";
import { featureInfo, infoOf, missingInfo, sourceOf, subOf, variantOf } from "../info";
import type { NodeData } from "../types";
import { depId } from "./shared";

/**
 * Everything the feature tree shows, without positions. The tree is laid out by `layoutFeatureTree`,
 * which also runs in the browser, so folding a branch re-lays the tree without a server round trip.
 */
export interface FeatureSpec {
  root: { id: string; data: NodeData };
  /** Left of the feature: API, Inputs, Outputs, Dependencies. */
  left: Branch[];
  /** Right of the feature: the process, one row per step with the calls it makes beside it. */
  process: { id: string; data: NodeData; steps: { id: string; data: NodeData; calls: { id: string; data: NodeData }[] }[] };
  aliases: Record<string, string>;
  focus: Record<string, string[]>;
}

export interface Branch {
  id: string;
  data: NodeData;
  kids: { id: string; data: NodeData }[];
}

const branch = (label: string, count: number, left: boolean, title: string): NodeData => ({ variant: "branch", label, branch: true, count, left, info: { variant: "branch", title, description: "Click to fold or unfold this branch." } });

export function featureSpec(m: Model, f: Feature): FeatureSpec {
  const viewer = { platform: f.platform };
  const op = f.operation;
  const left: Branch[] = [];

  // API
  const endpoint = op
    ? { variant: "endpoint" as const, label: `${op.method} ${op.path}`, sub: [op.auth, op.ok].filter(Boolean).join(" · "),
        info: { variant: "endpoint" as const, title: "Endpoint", source: `architecture/${op.source.file}:${op.source.line}`,
          rows: [["Operation", op.operationId], ["Method", op.method], ["Path", op.path], ["Auth", op.auth ?? "—"], ["Success", op.ok ?? "—"]] as [string, string][],
          table: op.errors.length ? { title: "Errors", head: ["Code", "When"], rows: op.errors } : undefined } }
    : f.trigger
      ? { variant: "event" as const, label: `on ${m.entities[f.trigger.event ?? ""]?.name ?? f.trigger.ref}`, sub: "event trigger", info: f.trigger.event ? infoOf(m, m.entities[f.trigger.event]) : missingInfo(f.trigger.missing ?? { ref: f.trigger.ref, reason: "not found" }) }
      : { variant: "missing" as const, label: `Missing operation ${f.apiRef}`, missing: true, info: missingInfo({ ref: f.apiRef ?? "api", reason: "the operation is not in the service contract" }) };
  left.push({ id: nodeId.api, data: branch("API", 1, true, "API"), kids: [{ id: nodeId.apiEndpoint, data: endpoint }] });

  // Inputs and outputs come from the contract.
  const contractSrc = op ? `architecture/${op.source.file}:${op.source.line}` : undefined;
  const schema = (variant: "input" | "output", title: string, fields: Feature["input"]): NodeData => ({
    variant, label: title, fields,
    info: { variant, title, source: contractSrc, description: op ? "From the service contract (OpenAPI). Edit the contract file to change it." : undefined,
      table: { title: "Fields", head: ["Field", "Type", variant === "input" ? "Rule" : "Note"], rows: fields.map((x) => [x.name, x.type, x.rule ?? ""]) } },
  });
  left.push({ id: nodeId.input, data: branch("Inputs", 1, true, "Inputs"), kids: [{ id: nodeId.inputFields, data: schema("input", "Request fields", f.input) }] });
  left.push({ id: nodeId.output, data: branch("Outputs", 1, true, "Outputs"), kids: [{ id: nodeId.outputFields, data: schema("output", "Response fields", f.output) }] });

  // Dependencies: every distinct target, resolved or missing.
  const deps = new Map<string, { id: string; data: NodeData }>();
  for (const st of f.steps) for (const c of st.calls) {
    const id = depId(m, c.to, c.ref);
    if (deps.has(id)) continue;
    const t = c.to ? m.entities[c.to] : null;
    deps.set(id, {
      id,
      data: t
        ? { variant: variantOf(t, viewer), label: t.name, sub: subOf(t), essential: t.kind === "function" && (t as FunctionEntity).essential, info: { ...infoOf(m, t, viewer), action: { label: `Open ${t.name}`, href: urlOf(t.address) } } }
        : { variant: "missing", label: `Missing: ${c.ref}`, sub: c.missing?.expectedFile, missing: true, info: missingInfo(c.missing ?? { ref: c.ref, reason: "not found" }) },
    });
  }
  left.push({ id: nodeId.group("deps"), data: branch("Dependencies", deps.size, true, "Dependencies"), kids: [...deps.values()] });

  // Process
  const aliases: Record<string, string> = {};
  const focus: Record<string, string[]> = {};
  const spine = [nodeId.feature(f.id), nodeId.group("process"), nodeId.group("deps")];
  const steps = f.steps.map((st) => {
    const sid = nodeId.process(st.id);
    aliases[`process_${st.number}_${st.id}`] = sid;
    aliases[`process_${st.number}_${st.id.replace(/-/g, "_")}`] = sid;
    const calls = st.calls.map((c) => {
      const t = c.to ? m.entities[c.to] : null;
      const cid = nodeId.call(st.id, c.id);
      const dep = depId(m, c.to, c.ref);
      focus[cid] = [...spine, sid, cid, dep];
      return {
        id: cid,
        data: {
          variant: t ? variantOf(t, viewer) : "missing",
          label: t?.name ?? `Missing: ${c.ref}`,
          io: { sends: c.sends, gets: c.gets },
          star: t?.kind === "function" && (t as FunctionEntity).essential,
          missing: !t,
          info: {
            ...(t ? infoOf(m, t, viewer) : missingInfo(c.missing ?? { ref: c.ref, reason: "not found" })),
            title: t?.name ?? `Missing: ${c.ref}`,
            description: `Called by step ${st.number}: ${st.label}.`,
            rows: [["Sends", c.sends ?? "—"], ["Gets back", c.gets ?? "—"], ["Target", c.to ?? c.ref], ...(t ? (infoOf(m, t, viewer).rows ?? []).slice(0, 3) : [])] as [string, string][],
            action: t ? { label: `Open ${t.name}`, href: urlOf(t.address) } : undefined,
          },
        } satisfies NodeData,
      };
    });
    focus[sid] = [...spine, sid, ...calls.map((c) => c.id), ...st.calls.map((c) => depId(m, c.to, c.ref))];
    return {
      id: sid,
      data: {
        variant: st.kind,
        label: `${st.number}. ${st.label}`,
        sub: st.in || st.out ? `${st.in ?? "…"} → ${st.out ?? "…"}` : undefined,
        info: {
          variant: st.kind, title: `${st.number}. ${st.label}`, description: st.does, source: `${sourceOf(f)}`,
          rows: [["Step id", st.id], ["Takes in", st.in ?? "—"], ["Hands on", st.out ?? "—"]] as [string, string][],
          rules: st.rules, map: st.map,
          table: st.calls.length ? { title: "Calls", head: ["Dependency", "Sends", "Gets back"], rows: st.calls.map((c) => [(c.to && m.entities[c.to]?.name) || `Missing: ${c.ref}`, c.sends ?? "", c.gets ?? ""]) } : undefined,
        },
      } satisfies NodeData,
      calls,
    };
  });
  // A dependency lights every call to it, and the steps making them.
  for (const d of deps.keys()) {
    const callers = steps.flatMap((s) => s.calls.filter((c) => focus[c.id]?.includes(d)).flatMap((c) => [s.id, c.id]));
    focus[d] = [...spine, d, ...callers];
  }
  for (const io of ["input", "output"] as const)
    for (const fld of f[io]) aliases[`${io}:${fld.name}`] = io === "input" ? nodeId.inputFields : nodeId.outputFields;

  return {
    root: { id: nodeId.feature(f.id), data: { variant: "feature", label: f.name, sub: subOf(f) ?? (f.trigger ? `on ${f.trigger.ref}` : undefined), big: true, info: featureInfo(m, f) } },
    left,
    process: { id: nodeId.group("process"), data: branch("Process", f.steps.length, false, "Process"), steps },
    aliases,
    focus,
  };
}

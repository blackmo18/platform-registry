import protobuf from "protobufjs";
import type { Diagnostic, Field } from "../model/types";
import type { ContractAdapter, GrpcContract, Rpc } from "./types";

/** A readable type for a proto field: string, School, string[], map<string, int32>. */
function typeOf(f: protobuf.Field): string {
  const short = f.type.split(".").pop()!;
  if (f instanceof protobuf.MapField) return `map<${f.keyType}, ${short}>`;
  return f.repeated ? `${short}[]` : short;
}

function fieldsOf(root: protobuf.Root, name: string): Field[] {
  const type = root.lookupType(name);
  return type.fieldsArray.map((f) => ({
    name: f.name,
    type: typeOf(f),
    rule: [`#${f.id}`, f.options?.proto3_optional ? "optional" : "", f.comment ?? ""].filter(Boolean).join(" · "),
  }));
}

/** 1-based line of `rpc <Method>` inside `service <Service>`, or of the service, or 1. */
function lineOf(source: string, service: string, method?: string): number {
  const lines = source.split("\n");
  const start = lines.findIndex((l) => new RegExp(`^\\s*service\\s+${service}\\b`).test(l));
  if (start < 0) return 1;
  if (!method) return start + 1;
  const hit = lines.findIndex((l, i) => i > start && new RegExp(`^\\s*rpc\\s+${method}\\b`).test(l));
  return (hit < 0 ? start : hit) + 1;
}

function servicesIn(ns: protobuf.NamespaceBase): protobuf.Service[] {
  return ns.nestedArray.flatMap((n) => [...(n instanceof protobuf.Service ? [n] : []), ...(n instanceof protobuf.Namespace ? servicesIn(n) : [])]);
}

/** gRPC contracts are .proto files (proto3). Each rpc is keyed "Service.Method". */
export const grpcAdapter: ContractAdapter<GrpcContract> = {
  async parse(source, file) {
    const diagnostics: Diagnostic[] = [];
    let parsed: protobuf.IParserResult;
    try {
      parsed = protobuf.parse(source, { keepCase: true, alternateCommentMode: true });
      parsed.root.resolveAll();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const line = Number(/line (\d+)/.exec(message)?.[1] ?? 1);
      diagnostics.push({ severity: "error", group: "Contracts", file, line, col: 1, message: `Invalid .proto file: ${message}`, hint: "Imports of other .proto files are not followed: declare the messages in this file." });
      return { value: null, diagnostics };
    }

    const rpcs: Record<string, Rpc> = {};
    const services = servicesIn(parsed.root);
    if (!services.length) diagnostics.push({ severity: "warning", group: "Contracts", file, line: 1, col: 1, message: "This .proto file declares no service, so no feature can use it." });
    for (const svc of services) {
      for (const m of svc.methodsArray) {
        rpcs[`${svc.name}.${m.name}`] = {
          service: svc.name,
          method: m.name,
          fullName: `${svc.fullName.replace(/^\./, "")}.${m.name}`,
          request: m.requestType.split(".").pop()!,
          response: m.responseType.split(".").pop()!,
          input: fieldsOf(parsed.root, m.resolvedRequestType?.fullName ?? m.requestType),
          output: fieldsOf(parsed.root, m.resolvedResponseType?.fullName ?? m.responseType),
          clientStream: !!m.requestStream,
          serverStream: !!m.responseStream,
          description: m.comment ?? undefined,
          ...(m.options?.deprecated ? { deprecated: true } : {}),
          file,
          line: lineOf(source, svc.name, m.name),
        };
      }
    }
    return { value: { package: parsed.package ?? undefined, rpcs }, diagnostics };
  },
};

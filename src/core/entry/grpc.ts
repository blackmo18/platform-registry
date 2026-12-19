import { z } from "zod";
import type { Rpc } from "../contracts/types";
import { closest } from "../text";
import { lineLabel, unresolved, type EntryKind } from "./types";

const streaming = (r: Rpc) =>
  r.clientStream && r.serverStream ? "bidirectional stream" : r.clientStream ? "client stream" : r.serverStream ? "server stream" : "unary";

/** `entry: { grpc: Service.Method }`: an rpc in one of the .proto files in the service folder. */
export const grpc: EntryKind<string, "grpc"> = {
  protocol: "grpc",
  schema: z.string().regex(/^(?:[A-Za-z_][\w]*\.)+[A-Za-z_]\w*$/, "must be Service.Method, e.g. SchoolLookup.GetSchool").describe("Service.Method of an rpc in a .proto file in the service folder"),
  example: "grpc: SchoolLookup.GetSchool",
  resolve(ref, ctx) {
    const protos = ctx.contracts.grpc.get(ctx.contract);
    // "school.v1.SchoolLookup.GetSchool" and "SchoolLookup.GetSchool" both work.
    const rpc = protos && (protos.contract.rpcs[ref] ?? Object.values(protos.contract.rpcs).find((r) => r.fullName === ref));
    const dir = ctx.contractDir;
    if (!protos) {
      ctx.report({ ...ctx.at, group: "Missing files", message: `entry grpc "${ref}" needs a .proto file in ${dir}/, but there is none.`, hint: `Create ${dir}/<name>.proto declaring the ${ref.split(".").slice(-2).join(" rpc ")}.` });
      return unresolved("grpc", ref, "gRPC", `Missing rpc ${ref}`, { ref, reason: "the service has no .proto contract", expectedFile: `${dir}/<name>.proto` });
    }
    if (!rpc) {
      const names = Object.keys(protos.contract.rpcs);
      const guess = closest(ref, names);
      ctx.report({ ...ctx.at, group: "Missing files", message: `rpc "${ref}" is not in ${protos.files.join(", ")}.`, hint: guess ? `Did you mean "${guess}"?` : `Available: ${names.join(", ") || "none"}.` });
      return unresolved("grpc", ref, "gRPC", `Missing rpc ${ref}`, { ref, reason: "the rpc is not in the service's .proto files", expectedFile: protos.files[0] });
    }
    const key = `${rpc.service}.${rpc.method}`;
    return {
      protocol: "grpc", ref: key, badge: "gRPC", label: `rpc ${key}`,
      rows: [["Service", rpc.service], ["Method", rpc.method], ["Full name", rpc.fullName], ["Request", `${rpc.clientStream ? "stream " : ""}${rpc.request}`], ["Response", `${rpc.serverStream ? "stream " : ""}${rpc.response}`], ["Streaming", streaming(rpc)]],
      input: rpc.input, output: rpc.output, errors: [], inputTitle: `${rpc.request} fields`, outputTitle: `${rpc.response} fields`,
      contractNote: "From the service's .proto file. Edit it to change the messages.", source: { file: rpc.file, line: rpc.line },
      reply: "response", repeats: false, outcome: [], deprecated: !!rpc.deprecated,
    };
  },
  unused(used, ctx) {
    for (const [line, p] of ctx.contracts.grpc)
      for (const [key, rpc] of Object.entries(p.contract.rpcs))
        if (!used.has(`${line}#${key}`))
          ctx.report({ severity: "warning", group: "Contracts", file: rpc.file, line: rpc.line, col: 1, message: `rpc "${key}" is not used by any feature of ${lineLabel(line, ctx.contracts.grpc.keys())}.` });
  },
};

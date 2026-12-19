import { pascal } from "../templates";
import { ScaffoldError } from "../workspace";
import { step, type EntryContext, type EntryPlan } from "./types";

/** The same text with comments and strings blanked, so braces and names in them are not counted. */
const code = (s: string) => s.replace(/\/\/.*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"/g, (m) => m.replace(/[^\n]/g, " "));

const messages = (method: string) => `message ${method}Request {\n  string id = 1;\n}\n\nmessage ${method}Response {\n  string id = 1;\n}\n`;
const rpc = (method: string) => `  rpc ${method} (${method}Request) returns (${method}Response);\n`;
const proto = (ctx: EntryContext, service: string, method: string) =>
  `syntax = "proto3";\n\npackage ${ctx.platform}.${ctx.service}.v${/\/v(\d+)$/.exec(ctx.contractDir)?.[1] ?? 0};\n`.replace(/-/g, "_") + `\nservice ${service} {\n${rpc(method)}}\n\n${messages(method)}`;

/** Where the closing brace of the block opened at `open` is. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  throw new ScaffoldError("The .proto file has an unclosed block.");
}

/**
 * Adds an rpc to the service's one gRPC service, or writes a .proto: <service>.proto when there is none,
 * <feature>.proto when there is more than one place it could go.
 */
export function grpc(_detail: string | undefined, ctx: EntryContext): EntryPlan {
  const method = pascal(ctx.feature);
  const files = ctx.ws.list(ctx.contractDir).filter((f) => f.endsWith(".proto")).map((f) => {
    const rel = `${ctx.contractDir}/${f}`;
    const source = ctx.ws.read(rel);
    const text = code(source);
    return { rel, source, text, services: [...text.matchAll(/\bservice\s+(\w+)\s*\{/g)] };
  });
  const taken = files.find((f) => new RegExp(`\\b(?:rpc\\s+${method}|message\\s+${method}(?:Request|Response))\\b`).test(f.text));
  if (taken) throw new ScaffoldError(`architecture/${taken.rel} already declares ${method}. Pick another feature id.`);

  const blocks = files.flatMap((f) => f.services.map((match) => ({ file: f, match })));
  let service: string;
  if (blocks.length === 1) {
    const [{ file, match }] = blocks;
    service = match[1];
    const end = closing(file.text, match.index + match[0].length - 1);
    const before = file.source.slice(0, end).replace(/[ \t]*$/, "");
    ctx.ws.update(file.rel, `${before}${before.endsWith("\n") ? "" : "\n"}${rpc(method)}${file.source.slice(end).trimEnd()}\n\n${messages(method)}`);
  } else {
    const name = files.length ? ctx.feature : ctx.service;
    service = files.length ? `${method}Service` : pascal(ctx.service);
    ctx.ws.create(`${ctx.contractDir}/${name}.proto`, proto(ctx, service, method));
  }
  return {
    entry: { grpc: `${service}.${method}` },
    processes: [step("validate-input", "validation", "Validate input", "Checks the request."), step("respond", "response", "Respond", "Returns the reply.")],
  };
}

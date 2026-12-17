import { z } from "zod";
import { parseYamlLocated, positionOf } from "../model/positions";
import type { Diagnostic } from "../model/types";
import type { ContractAdapter, SignatureContract } from "./types";

const field = z.strictObject({ name: z.string().min(1), type: z.string().min(1), description: z.string().optional() });
const FileSchema = z.strictObject({
  signatures: z.record(z.string(), z.strictObject({ input: z.array(field), output: z.array(field), throws: z.array(z.string()).optional() })),
});

/** `*.contract.yaml` files hold function signatures, so a function's contract can change without editing the function file. */
export const signatureAdapter: ContractAdapter<SignatureContract> = {
  async parse(source, file) {
    const diagnostics: Diagnostic[] = [];
    const located = parseYamlLocated(source);
    for (const e of located.syntaxErrors)
      diagnostics.push({ severity: "error", group: "Contracts", file, line: e.line, col: e.col, message: `YAML syntax: ${e.message}` });
    if (!located.data) return { value: null, diagnostics };
    const parsed = FileSchema.safeParse(located.data);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [line, col] = positionOf(located.positions, issue.path as (string | number)[]);
        diagnostics.push({ severity: "error", group: "Contracts", file, line, col, message: issue.message });
      }
      return { value: null, diagnostics };
    }
    const signatures: SignatureContract["signatures"] = {};
    for (const [name, s] of Object.entries(parsed.data.signatures)) {
      const strip = (f: z.infer<typeof field>) => ({ name: f.name, type: f.type, rule: f.description });
      signatures[name] = { input: s.input.map(strip), output: s.output.map(strip), throws: s.throws ?? [], line: located.positions[`signatures.${name}`]?.[0] ?? 1 };
    }
    return { value: { signatures }, diagnostics };
  },
};

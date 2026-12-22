/**
 * Fingerprints of YAML content, to tell whether it changed: the same data gives the same fingerprint
 * however it is laid out, ordered or commented. Pure JS, so it runs wherever the model is built. It
 * detects changes; it is not a security hash.
 */

/** JSON with object keys sorted, so key order doesn't matter. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value).filter((k) => (value as Record<string, unknown>)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/** FNV-1a, 64 bits, as 16 hex characters. */
export function fnv1a(text: string): string {
  const prime = BigInt("0x100000001b3");
  const mask = BigInt("0xffffffffffffffff");
  let h = BigInt("0xcbf29ce484222325");
  for (const byte of new TextEncoder().encode(text)) h = ((h ^ BigInt(byte)) * prime) & mask;
  return h.toString(16).padStart(16, "0");
}

/** A function's fingerprint: its content without `final` and `version`, which freezing and its acknowledgement change, and `code`. */
export function functionFingerprint(doc: Record<string, unknown>): string {
  const { final: _final, version: _version, code: _code, ...content } = doc; // eslint-disable-line @typescript-eslint/no-unused-vars
  return fnv1a(stableStringify(Array.isArray(content.processes) ? { ...content, processes: withoutCode(content.processes) } : content));
}

/** Steps and groups without their `code:` links: moving a file is not a change of design. */
export function withoutCode(items: unknown[]): unknown[] {
  return items.map((item) => {
    if (!item || typeof item !== "object") return item;
    const { code: _code, ...rest } = item as Record<string, unknown>; // eslint-disable-line @typescript-eslint/no-unused-vars
    return Array.isArray(rest.steps) ? { ...rest, steps: withoutCode(rest.steps) } : rest;
  });
}

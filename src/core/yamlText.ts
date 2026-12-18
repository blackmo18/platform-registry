/** A string as a YAML scalar on one line: plain when that reads back the same, quoted otherwise. */
export function toFlowYaml(s: string): string {
  return /^[A-Za-z0-9_][^:#{}[\],&*!|>'"%@`]*$/.test(s) && s.trim() === s ? s : JSON.stringify(s);
}

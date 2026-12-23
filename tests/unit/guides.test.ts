import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature } from "@/core/model/types";
import { USAGE } from "../../scripts/code/run";
import { append } from "../../scripts/scaffold/yaml";
import { scaffold } from "../../scripts/scaffold";
import { parse } from "yaml";
import { loadVariant } from "./helpers";

const root = path.resolve(__dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

describe("docs/from-conversation.md", () => {
  it("has an example that passes check with no errors or warnings", async () => {
    const blocks = [...read("docs/from-conversation.md").matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]);
    const m = await loadVariant(async (d) => {
      await scaffold({ kind: "feature", address: "student/student/transfer", root: d, entry: "http:post", path: "/students/{id}/transfer", draft: true });
      writeFileSync(path.join(d, "platforms/student/services/student/features/transfer/v0/feature.yaml"), blocks[0]);
      const api = path.join(d, "platforms/student/services/student/contracts/v2/api.openapi.yaml");
      let text = readFileSync(api, "utf8");
      for (const [code, body] of Object.entries(parse(blocks[1]) as object)) text = append(text, ["paths", "/students/{id}/transfer", "post", "responses"], code, body);
      writeFileSync(api, text);
      expect((await new ArchitectureLoader(d).load()).model.diagnostics).toEqual([]);
    });
    const f = m.entities["student/student/transfer"] as Feature;
    expect(f.errors.map(([c]) => c)).toEqual(expect.arrayContaining(["422", "503"]));
  });
});

describe("docs/code-mapping.md", () => {
  const guide = read("docs/code-mapping.md");
  it("has an example code map that passes check with no errors or warnings", async () => {
    const example = /```yaml\n([\s\S]*?)```/.exec(guide)![1];
    const m = await loadVariant(async (d) => writeFileSync(path.join(d, "../code-map/student/student.yaml"), example));
    expect(m.diagnostics).toEqual([]);
    expect((m.entities["student/student/find"] as Feature).steps.find((s) => s.id === "validate-query")!.code).toHaveLength(2);
  });
  it("names only commands that exist", () => {
    const used = [...guide.matchAll(/code -- (\w+)/g)].map((x) => x[1]);
    expect(used.length).toBeGreaterThan(5);
    for (const c of new Set(used)) expect(USAGE).toContain(`\n  ${c} `);
  });
});

it("every skill names guides that exist", () => {
  for (const s of readdirSync(path.join(root, ".claude/skills"))) {
    const text = read(`.claude/skills/${s}/SKILL.md`);
    expect(text).toContain(`name: ${s}`);
    for (const [, f] of text.matchAll(/`(docs\/[^`]+)`/g)) expect(read(f).length).toBeGreaterThan(0);
  }
});

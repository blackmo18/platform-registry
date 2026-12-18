import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildReference, withReference } from "../../scripts/reference";

const GUIDE = path.resolve(__dirname, "../../docs/architecture-dsl.md");

describe("docs/architecture-dsl.md", () => {
  it("has a reference that matches the schemas (run npm run docs if this fails)", () => {
    const guide = readFileSync(GUIDE, "utf8");
    expect(withReference(guide), "The guide's reference is out of date: run npm run docs").toBe(guide);
  });

  it("lists every key and allowed value check enforces", () => {
    const ref = buildReference();
    for (const text of ["`entry.webhook.from`", "`outcome.dead-letter`", "`processes[].calls[].effect`", "`eventbridge`", "`school/roster/ev/roster-inbox`"])
      expect(ref).toContain(text);
  });
});

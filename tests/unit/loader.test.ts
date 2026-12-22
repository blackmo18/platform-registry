import { cp, mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ArchitectureLoader } from "@/core/model/load";
import { SAMPLE } from "./helpers";

describe("loader", () => {
  it("loads the sample architecture with no problems", async () => {
    const { model, stats } = await new ArchitectureLoader(SAMPLE).load();
    expect(model.diagnostics).toEqual([]);
    expect(model.platforms).toEqual(["fees", "identity", "notify", "school", "student"]);
    expect(stats.parsed.length).toBe(stats.files);
  });

  it("loads the real architecture/ folder with no problems", async () => {
    const { model } = await new ArchitectureLoader(path.resolve(__dirname, "../../architecture")).load();
    expect(model.diagnostics).toEqual([]);
  });

  it("re-parses only the files that changed", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "registry-"));
    try {
      await cp(SAMPLE, dir, { recursive: true });
      const loader = new ArchitectureLoader(dir);
      const first = await loader.load();
      const again = await loader.load();
      expect(again.stats.parsed).toEqual([]);
      expect(again.stats.reused).toBe(first.stats.files);
      expect(again.model).toBe(first.model); // linking is memoised too

      const file = path.join(dir, "platforms/school/services/roster/features/enroll/v1/feature.yaml");
      const later = new Date(Date.now() + 5000);
      await utimes(file, later, later);
      const third = await loader.load();
      expect(third.stats.parsed).toEqual(["platforms/school/services/roster/features/enroll/v1/feature.yaml"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

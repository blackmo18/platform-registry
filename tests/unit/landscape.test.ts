import { beforeAll, describe, expect, it } from "vitest";
import { ArchitectureLoader } from "@/core/model/load";
import { contextOf, landscape, serviceView } from "@/core/landscape";
import type { Feature, Model } from "@/core/model/types";
import { featureSpec } from "@/core/graph/views/feature";
import { pageView } from "@/core/page";
import { scaffold } from "../../scripts/scaffold";
import { version } from "../../scripts/scaffold/version";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const FIND = "platforms/student/services/student/features/find/v1/feature.yaml";

describe("context above a feature", () => {
  let m: Model;
  beforeAll(async () => { m = (await new ArchitectureLoader(SAMPLE).load()).model; });

  it("lists every platform and service, and what crosses platforms", () => {
    const l = landscape(m);
    expect(l.platforms.map((p) => p.address)).toEqual(m.platforms);
    expect(l.links).toContainEqual({ from: "student/student", to: "school/schools", how: "GET /schools" });
    expect(l.links.every((x) => x.from.split("/")[0] !== x.to.split("/")[0])).toBe(true);
    // Read before every design: it has to stay short.
    expect(contextOf(m, null).markdown.length).toBeLessThan(5000);
  });
  it("says for a service who calls it, at which step, and who is on each end of an event", () => {
    const v = serviceView(m, "student/student");
    expect(v.calledBy).toEqual(["client/web (client app)", "fees/payments/create-payment#check-student -> student/student"]);
    expect(v.events.find((e) => e.address === "student/student/ev/student-registered")!.to).toEqual(["student/reporting/rollup"]);
    expect(contextOf(m, "student").markdown).toContain("Student Reporting");
    expect(() => contextOf(m, "nope")).toThrow(/not a platform, service or feature/);
  });
});

describe("a feature designed before it is built", () => {
  const draft = (d: string) => replaceIn(d, FIND, /^status: live.*$/m, "status: draft");
  it("may be the line its service loads, and is marked DRAFT everywhere", async () => {
    const m = await loadVariant(draft);
    expect(m.diagnostics).toEqual([]);
    const f = m.entities["student/student/find"] as Feature;
    expect(f.status).toBe("draft");
    const root = featureSpec(m, f).root.data;
    expect([root.draft, root.info!.draft]).toEqual([true, true]);
    const card = pageView(m, { view: "service", platform: "student", service: "student" })!.lists[0].cards.find((c) => c.key === f.address)!;
    expect(card.info.draft).toBe(true);
    expect(contextOf(m, "student/student").markdown).toContain("1.0.1 · DRAFT");
  });
  it("still can't replace a line that is served", async () => {
    const m = await loadVariant((d) => replaceIn(d, "platforms/student/services/student/features/register/v2/feature.yaml", /^status: live.*$/m, "status: draft"));
    expect(m.diagnostics.some((d) => d.severity === "error" && /which is draft/.test(d.message))).toBe(true);
  });
  it("is made with --draft, passes check, and goes live", async () => {
    const m = await loadVariant(async (d) => {
      await scaffold({ kind: "feature", address: "student/student/export", root: d, entry: "cron", draft: true });
      expect((await new ArchitectureLoader(d).load()).model.entities["student/student/export"]).toMatchObject({ status: "draft" });
      version({ root: d, address: "student/student/export@v0", status: "live" });
      await expect(scaffold({ kind: "resource", address: "student/x", root: d, draft: true })).rejects.toThrow(/Only a feature/);
    });
    expect(m.entities["student/student/export"]).toMatchObject({ status: "current" });
    expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });
});

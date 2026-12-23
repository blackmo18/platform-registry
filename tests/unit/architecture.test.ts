import { expect, it } from "vitest";
import { ArchitectureLoader } from "@/core/model/load";
import { pageView } from "@/core/page";
import { REAL } from "./helpers";

/** The team's own files, which change often: they must check clean and draw, whatever they say. */
it("the real architecture checks clean, and every feature and function page builds", async () => {
  const { model } = await new ArchitectureLoader(REAL).load();
  expect(model.diagnostics).toEqual([]);
  for (const e of Object.values(model.entities)) {
    const [platform, service, ...rest] = e.address.split("/");
    if (e.kind === "feature" && !e.address.includes("@")) expect(pageView(model, { view: "feature", platform, service, feature: rest[0] }), e.address).toBeTruthy();
    if (e.kind === "function") expect(pageView(model, { view: "function", owner: e.owner, fn: e.id }), e.address).toBeTruthy();
  }
});

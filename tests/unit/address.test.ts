import { describe, expect, it } from "vitest";
import { candidates, createCommand, expectedFile, kindOf } from "@/core/address";
import { urlOf } from "@/core/urls";

describe("addresses", () => {
  it.each([
    ["school", "platform", "platforms/school/platform.yaml"],
    ["school/roster", "service", "platforms/school/services/roster/service.yaml"],
    ["school/roster/enroll", "feature", "platforms/school/services/roster/features/enroll.yaml"],
    ["school/roster/fn/map", "function", "platforms/school/services/roster/functions/map.yaml"],
    ["school/res/roster-db", "resource", "platforms/school/resources/roster-db.yaml"],
    ["lib/shared", "library", "libraries/shared/library.yaml"],
    ["lib/shared/validate-uuid", "function", "libraries/shared/functions/validate-uuid.yaml"],
    ["client/web", "client", "clients/web.yaml"],
  ])("%s is a %s in %s", (a, kind, file) => {
    expect(kindOf(a)).toBe(kind);
    expect(expectedFile(a)).toBe(file);
  });

  it("resolves short references inside a platform and service, most specific first", () => {
    expect(candidates("roster-db", { platform: "school", service: "roster" })).toEqual([
      "school/res/roster-db",
      "school/roster/fn/roster-db",
      "school/roster/ev/roster-db",
      "school/roster-db",
      "roster-db",
    ]);
    expect(candidates("fn/map", { platform: "school", service: "roster" })).toEqual(["school/roster/fn/map"]);
    expect(candidates("lib/shared/validate-uuid", { platform: "school" })).toEqual(["lib/shared/validate-uuid"]);
  });

  it("gives the create command for a missing entity", () => {
    expect(createCommand("school/res/roster-dbb")).toBe("npm run new -- resource school/res/roster-dbb");
  });

  it("maps addresses to page URLs", () => {
    expect(urlOf("school/roster/enroll")).toBe("/platform/school/service/roster/feature/enroll");
    expect(urlOf("lib/shared/validate-uuid")).toBe("/library/shared/function/validate-uuid");
    expect(urlOf("school/res/roster-db")).toBe("/platform/school#dep:school/res/roster-db");
  });
});

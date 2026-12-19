import { describe, expect, it } from "vitest";
import { candidates, createCommand, expectedFile, kindOf, libraryOf, scopeOf, serviceOf } from "@/core/address";
import { urlOf } from "@/core/urls";

describe("addresses", () => {
  it.each([
    ["school", "platform", "platforms/school/platform.yaml"],
    ["school/roster", "service", "platforms/school/services/roster/service.yaml"],
    ["school/roster/enroll@v1", "feature", "platforms/school/services/roster/features/enroll/v1/feature.yaml"],
    // A bare address has no line of its own: v0 is where npm run new starts one.
    ["school/roster/enroll", "feature", "platforms/school/services/roster/features/enroll/v0/feature.yaml"],
    ["school/roster/fn/map", "function", "platforms/school/services/roster/functions/map.yaml"],
    ["school/res/roster-db@v1", "resource", "platforms/school/resources/roster-db/v1/resource.yaml"],
    ["lib/shared@v2", "library", "libraries/shared/v2/library.yaml"],
    ["lib/shared@v2/validate-uuid", "function", "libraries/shared/v2/functions/validate-uuid.yaml"],
    ["client/web@v1", "client", "clients/web/v1/client.yaml"],
    ["school/roster/res/cache@v1", "resource", "platforms/school/services/roster/resources/cache/v1/resource.yaml"],
    ["school/lib/rules@v1", "library", "platforms/school/libraries/rules/v1/library.yaml"],
    ["school/lib/rules@v1/check", "function", "platforms/school/libraries/rules/v1/functions/check.yaml"],
    ["school/roster/lib/rules@v1", "library", "platforms/school/services/roster/libraries/rules/v1/library.yaml"],
    ["school/roster/lib/rules@v1/check", "function", "platforms/school/services/roster/libraries/rules/v1/functions/check.yaml"],
  ])("%s is a %s in %s", (a, kind, file) => {
    expect(kindOf(a)).toBe(kind);
    expect(expectedFile(a)).toBe(file);
  });

  it("resolves short references inside a platform and service, most specific first", () => {
    expect(candidates("roster-db", { platform: "school", service: "roster" })).toEqual([
      "school/roster/res/roster-db",
      "school/res/roster-db",
      "school/roster/fn/roster-db",
      "school/roster/ev/roster-db",
      "school/roster-db",
      "roster-db",
    ]);
    expect(candidates("fn/map", { platform: "school", service: "roster" })).toEqual(["school/roster/fn/map"]);
    expect(candidates("lib/shared/validate-uuid", { platform: "school" })).toEqual(["school/lib/shared/validate-uuid", "lib/shared/validate-uuid"]);
    expect(candidates("lib/rules/check", { platform: "school", service: "roster" })).toEqual(["school/roster/lib/rules/check", "school/lib/rules/check", "lib/rules/check"]);
    expect(candidates("res/cache", { platform: "school", service: "roster" })).toEqual(["school/roster/res/cache", "school/res/cache"]);
    expect(candidates("lib/shared/validate-uuid", {})).toEqual(["lib/shared/validate-uuid"]);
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

describe("scopes", () => {
  it.each([
    ["lib/shared", { level: "global", owner: null }],
    ["lib/shared/validate-uuid", { level: "global", owner: null }],
    ["school/lib/rules", { level: "platform", owner: "school" }],
    ["school/lib/rules/check", { level: "platform", owner: "school" }],
    ["school/res/roster-db", { level: "platform", owner: "school" }],
    ["school/roster/lib/rules/check", { level: "service", owner: "school/roster" }],
    ["school/roster/res/cache", { level: "service", owner: "school/roster" }],
  ])("%s is scoped to %o", (a, scope) => expect(scopeOf(a)).toEqual(scope));

  it("has no scope for entities that are not libraries or resources", () => {
    expect(scopeOf("school/roster/fn/map")).toBeNull();
    expect(scopeOf("school/roster")).toBeNull();
  });

  it("finds the owning library and service", () => {
    expect(libraryOf("school/roster/lib/rules/check")).toBe("school/roster/lib/rules");
    expect(libraryOf("school/roster/fn/map")).toBeNull();
    expect(serviceOf("school/roster/lib/rules/check")).toBe("school/roster");
    expect(serviceOf("school/lib/rules/check")).toBeNull();
    expect(serviceOf("school/roster/res/cache")).toBe("school/roster");
  });
});

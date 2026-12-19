import fg from "fast-glob";
import { cp, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { briefMarkdown, featureBrief } from "@/core/context";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, Model, Service } from "@/core/model/types";
import { migrateVersions } from "../../scripts/migrate-versions";
import { movingCalls, version } from "../../scripts/scaffold/version";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const REG = "platforms/student/services/student/features/register";
const V1 = `${REG}/v1/feature.yaml`;
const V2 = `${REG}/v2/feature.yaml`;
const CONTRACT_V1 = "platforms/student/services/student/contracts/v1/api.openapi.yaml";
const PAY = "platforms/fees/services/payments/features/create-payment/v1/feature.yaml";

const versionDiags = (m: Model) => m.diagnostics.filter((d) => d.group === "Versions");
const messages = (m: Model) => m.diagnostics.map((d) => `${d.severity}: ${d.message}`);

/** Loads a copy of the sample, changed by `edit`, and also runs `after` on the copy before it is removed. */
async function inCopy<T>(edit: (dir: string) => Promise<void>, after: (dir: string) => Promise<T>) {
  const dir = await mkdtemp(path.join(tmpdir(), "registry-"));
  try {
    await cp(SAMPLE, dir, { recursive: true });
    await edit(dir);
    return await after(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const load = async (dir: string) => (await new ArchitectureLoader(dir).load()).model;

describe("versions", () => {
  it("loads every line; the bare address names the current one, others carry @v<n>", async () => {
    const m = await loadVariant(async () => {});
    const current = m.entities["student/student/register"] as Feature;
    const v1 = m.entities["student/student/register@v1"] as Feature;
    expect([current.major, current.status, current.entry.line]).toEqual([2, "current", "v2"]);
    expect([v1.major, v1.status, v1.sunset, v1.entry.line]).toEqual([1, "deprecated", "2027-06-30", "v1"]);
    expect(current.versions.map((v) => v.address)).toEqual(["student/student/register@v1", "student/student/register"]);
    expect(v1.entry.deprecated).toBe(true);
    expect(versionDiags(m)).toEqual([]);
  });

  it("keeps an archived line out of its service's features, but loads it", async () => {
    const m = await loadVariant(async (dir) => {
      await replaceIn(dir, V1, "status: deprecated", "status: archived");
      await replaceIn(dir, V1, "sunset: 2027-06-30", "");
    });
    expect(m.entities["student/student/register@v1"]).toBeDefined();
    expect((m.entities["student/student"] as Service).features).not.toContain("student/student/register@v1");
  });

  it("wants exactly one current line", async () => {
    const two = await loadVariant(async (dir) => {
      await replaceIn(dir, V1, "status: deprecated", "status: current");
      await replaceIn(dir, V1, "sunset: 2027-06-30", "");
    });
    expect(messages(two).join("\n")).toMatch(/has 2 current versions/);
    const none = await loadVariant((dir) => replaceIn(dir, V2, "status: current", "status: live"));
    expect(messages(none).join("\n")).toMatch(/has no current version/);
  });

  it("wants the folder to match the major of version:", async () => {
    const m = await loadVariant((dir) => replaceIn(dir, V1, "version: 1.1.1", "version: 3.0.0"));
    expect(messages(m).join("\n")).toMatch(/version is 3\.0\.0, but the folder v1\/ holds the 1\.x\.y line/);
  });

  it("points a file left in the old flat layout at its version folder", async () => {
    const m = await loadVariant((dir) => rename(path.join(dir, V2), path.join(dir, `${REG}.yaml`)));
    const d = m.diagnostics.find((x) => x.file.endsWith("features/register.yaml"));
    expect(d?.message).toMatch(/features\/register\/v\d+\/feature\.yaml/);
    expect(d?.hint ?? d?.message).toMatch(/migrate-versions/);
  });

  it("refuses an unknown contract line, with a suggestion", async () => {
    const m = await loadVariant((dir) => replaceIn(dir, V1, "contract: v1", "contract: v3"));
    const d = m.diagnostics.find((x) => /v3/.test(x.message));
    expect(d?.severity).toBe("error");
    expect(`${d?.message} ${d?.hint}`).toMatch(/v1|v2/);
  });

  it("refuses two served lines on one operation of one contract line, but not a draft copy", async () => {
    const m = await loadVariant((dir) => replaceIn(dir, V2, "contract: v2", "contract: v1"));
    expect(messages(m).join("\n")).toMatch(/v\d and v\d of Register student both start from/);
    const draft = await loadVariant(async (dir) => {
      await replaceIn(dir, V2, "contract: v2", "contract: v1");
      await replaceIn(dir, V1, "status: deprecated", "status: draft");
      await replaceIn(dir, V1, "sunset: 2027-06-30", "");
      await replaceIn(dir, CONTRACT_V1, "deprecated: true", "deprecated: false");
    });
    expect(messages(draft).join("\n")).not.toMatch(/both start from/);
  });

  it("wants a deprecated line and its contract to agree, both ways", async () => {
    const unmarked = await loadVariant((dir) => replaceIn(dir, CONTRACT_V1, "deprecated: true", "deprecated: false"));
    expect(messages(unmarked)).toContainEqual(expect.stringMatching(/^warning: Register student v1 is deprecated, but its contract does not mark/));
    const live = await loadVariant(async (dir) => {
      await replaceIn(dir, V1, "status: deprecated", "status: live");
      await replaceIn(dir, V1, "sunset: 2027-06-30", "");
    });
    expect(messages(live)).toContainEqual(expect.stringMatching(/^warning: The contract marks .* deprecated, but Register student v1 is live/));
  });

  it("keeps a sunset to deprecated lines, and notes one that has passed", async () => {
    const onLive = await loadVariant(async (dir) => {
      await replaceIn(dir, V1, "status: deprecated", "status: live");
      await replaceIn(dir, CONTRACT_V1, "deprecated: true", "deprecated: false");
    });
    expect(messages(onLive)).toContainEqual(expect.stringMatching(/only a deprecated version has a sunset/));
    const passed = await loadVariant((dir) => replaceIn(dir, V1, "sunset: 2027-06-30", "sunset: 2020-01-01"));
    expect(messages(passed)).toContainEqual(expect.stringMatching(/^warning: .*passed its sunset on 2020-01-01/));
  });

  it("wants a contract's own version to match its folder's line", async () => {
    const m = await loadVariant(async (dir) => {
      const file = path.join(dir, CONTRACT_V1);
      const text = await readFile(file, "utf8");
      await writeFile(file, text.replace(/^(info:[\s\S]*?version:\s*)["']?1\./m, "$13."));
    });
    const d = m.diagnostics.find((x) => x.file === CONTRACT_V1 && /info\.version/.test(x.message));
    expect(d?.severity).toBe("warning");
    expect(d?.message).toMatch(/info\.version is 3\.x, but the folder v1\/ holds the 1\.x\.y line/);
    const proto = await loadVariant(async (dir) => {
      const [file] = await fg("platforms/*/services/*/contracts/v1/*.proto", { cwd: dir });
      await replaceIn(dir, file, ".v1;", ".v4;");
    });
    expect(messages(proto)).toContainEqual(expect.stringMatching(/^warning: package .*\.v4 is line v4, but the folder v1\/ holds line v1/));
  });

  it("warns on a call pinned to a deprecated line, and refuses one to an archived line", async () => {
    const pin = (dir: string) => replaceIn(dir, PAY, "to: student/student\n", "to: student/student/register@v1\n");
    const deprecated = await loadVariant(pin);
    const d = deprecated.diagnostics.find((x) => /calls Register student v1/.test(x.message));
    expect(d?.severity).toBe("warning");
    expect(d?.hint).toMatch(/student\/student\/register \(v2\)/);
    const archived = await loadVariant(async (dir) => {
      await pin(dir);
      await replaceIn(dir, V1, "status: deprecated", "status: archived");
      await replaceIn(dir, V1, "sunset: 2027-06-30", "");
    });
    expect(archived.diagnostics.find((x) => /calls Register student v1/.test(x.message))?.severity).toBe("error");
  });

  it("names the line, its status and the other lines in the brief", async () => {
    const m = await loadVariant(async () => {});
    const md = briefMarkdown(featureBrief(m, "student/student/register@v1"));
    expect(md).toMatch(/- Status: deprecated until 2027-06-30/);
    expect(md).toMatch(/`student\/student\/register` 2\.0\.0 current/);
    const pinned = await loadVariant((dir) => replaceIn(dir, PAY, "to: student/student\n", "to: student/student/register@v1\n"));
    expect(featureBrief(pinned, "student/student/register@v1").gaps.map((g) => g.kind)).toContain("deprecated-has-callers");
  });

  it("starts a major line as a draft copy that still passes check, and promotion demotes the old current line", async () => {
    await inCopy(async () => {}, async (dir) => {
      const made = version({ root: dir, address: "student/student/register", major: true });
      expect(made.map((c) => c.path)).toEqual([`${REG}/v3/feature.yaml`]);
      const text = await readFile(path.join(dir, REG, "v3/feature.yaml"), "utf8");
      expect(text).toMatch(/^version: 3\.0\.0$/m);
      expect(text).toMatch(/^status: draft/m);
      const m = await load(dir);
      expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      expect((m.entities["student/student/register@v3"] as Feature).status).toBe("draft");

      version({ root: dir, address: "student/student/register@v3", status: "current" });
      expect(await readFile(path.join(dir, V2), "utf8")).toMatch(/^status: live/m);
      const after = await load(dir);
      expect((after.entities["student/student/register"] as Feature).major).toBe(3);
    });
  });

  it("lists the calls that move when another line becomes current, and can pin them to the old line", async () => {
    await inCopy(
      async (dir) => {
        await replaceIn(dir, PAY, "to: student/student\n", "to: student/student/register\n");
        version({ root: dir, address: "student/student/register", major: true });
      },
      async (dir) => {
        const { from, calls } = await movingCalls(dir, "student/student/register@v3");
        expect(from).toBe(2);
        expect(calls).toEqual([{ file: PAY, line: 34, ref: "student/student/register", from: "fees/payments/create-payment", step: "check-student" }]);
        // The line that is already current moves nothing.
        expect((await movingCalls(dir, "student/student/register@v2")).calls).toEqual([]);

        version({ root: dir, address: "student/student/register@v3", status: "current", pin: calls });
        expect(await readFile(path.join(dir, PAY), "utf8")).toMatch(/^ {10}- to: student\/student\/register@v2$/m);
        expect((await movingCalls(dir, "student/student/register@v2")).calls).toEqual([]);
        const m = await load(dir);
        const step = (m.entities["fees/payments/create-payment"] as Feature).steps.find((st) => st.id === "check-student")!;
        expect(step.calls[0].to).toBe("student/student/register@v2");
      },
    );
  });

  it("does not count a call already pinned to a line as moving", async () => {
    await inCopy(
      async (dir) => {
        await replaceIn(dir, PAY, "to: student/student\n", "to: student/student/register@v2\n");
        version({ root: dir, address: "student/student/register", major: true });
      },
      async (dir) => expect((await movingCalls(dir, "student/student/register@v3")).calls).toEqual([]),
    );
  });

  it("migrates once: running it on the migrated sample moves nothing", async () => {
    await inCopy(async () => {}, async (dir) => expect(await migrateVersions(dir)).toEqual([]));
  });

  it("migrates a flat feature into its version folder, with status current", async () => {
    await inCopy(
      async (dir) => {
        const from = path.join(dir, "platforms/school/services/roster/features");
        const name = "enroll";
        await rename(path.join(from, name, "v1/feature.yaml"), path.join(from, `${name}.yaml`));
        await rm(path.join(from, name), { recursive: true });
      },
      async (dir) => {
        const moved = await migrateVersions(dir);
        expect(moved).toHaveLength(1);
        expect(moved[0][1]).toMatch(/features\/[^/]+\/v1\/feature\.yaml$/);
        expect(await migrateVersions(dir)).toEqual([]);
        expect(versionDiags(await load(dir))).toEqual([]);
      },
    );
  });
});

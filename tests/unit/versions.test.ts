import fg from "fast-glob";
import { cp, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { briefMarkdown, featureBrief } from "@/core/context";
import { ArchitectureLoader } from "@/core/model/load";
import type { Feature, Model, Service } from "@/core/model/types";
import { migrateVersions } from "../../scripts/migrate-versions";
import { setLink } from "../../scripts/code/links";
import { scaffold } from "../../scripts/scaffold";
import { movingCalls, pinnedCalls, version } from "../../scripts/scaffold/version";
import { loadVariant, replaceIn, SAMPLE } from "./helpers";

const REG = "platforms/student/services/student/features/register";
const V1 = `${REG}/v1/feature.yaml`;
const V2 = `${REG}/v2/feature.yaml`;
const CONTRACT_V1 = "platforms/student/services/student/contracts/v1/api.openapi.yaml";
const SERVICE = "platforms/student/services/student/service.yaml";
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

  describe("explicit loading: the parent names the line it loads", () => {
    const PLATFORM = "platforms/school/platform.yaml";
    const error = (m: Model, re: RegExp) => m.diagnostics.find((d) => re.test(d.message));

    it("is quiet on the sample", async () => {
      expect(versionDiags(await loadVariant(async () => {}))).toEqual([]);
    });

    it("follows the map: naming v1 makes v1 the bare address", async () => {
      const m = await loadVariant((dir) => replaceIn(dir, SERVICE, "register: v2", "register: v1"));
      expect((m.entities["student/student/register"] as Feature).major).toBe(1);
      expect(m.entities["student/student/register@v2"]).toBeDefined();
      // v1 is deprecated, so loading it is a warning that names the live line to load instead.
      const d = error(m, /features\.register loads v1, which is deprecated/);
      expect([d?.severity, d?.hint]).toEqual(["warning", "Load a live line: npm run versions -- student/student/register@v2 --default"]);
    });

    it("refuses status: current in a version file, pointing at the parent", async () => {
      const m = await loadVariant((dir) => replaceIn(dir, V2, "status: live", "status: current"));
      const d = error(m, /status: current is not written in a version file/);
      expect(d?.severity).toBe("error");
      expect(d?.hint).toMatch(/platforms\/student\/services\/student\/service\.yaml: features: \{ register: v2 \}/);
    });

    it("does not load a folder its parent does not list, and says what to add", async () => {
      const m = await loadVariant((dir) => replaceIn(dir, PLATFORM, "  roster-db: v1\n", ""));
      const d = error(m, /school\/res\/roster-db is not loaded/);
      expect(d?.severity).toBe("error");
      expect(d?.hint).toMatch(/resources: \{ roster-db: v1 \}/);
      expect(m.entities["school/res/roster-db"]).toBeUndefined();
      // A reference to it says why it is not there, instead of "not found".
      expect(messages(m).join("\n")).toMatch(/points at school\/res\/roster-db, which is not loaded because .*platform\.yaml does not list it/);
    });

    it("refuses an entry for a line that does not exist, or a child with no folder", async () => {
      const line = await loadVariant((dir) => replaceIn(dir, SERVICE, "register: v2", "register: v7"));
      expect(error(line, /features\.register loads v7, but .* has no v7\/ \(lines: v1, v2\)/)?.severity).toBe("error");
      const none = await loadVariant((dir) => replaceIn(dir, SERVICE, "register: v2", "register: v2\n  ghost: v1"));
      const d = error(none, /features\.ghost loads student\/student\/ghost, which has no folder/);
      expect([d?.severity, d?.group]).toEqual(["error", "Missing files"]);
    });

    it("refuses a draft or archived default", async () => {
      const draft = await loadVariant((dir) => replaceIn(dir, V2, "status: live", "status: draft"));
      expect(error(draft, /features\.register loads v2, which is draft/)?.severity).toBe("error");
    });

    it("works the same for clients and global libraries in registry.yaml", async () => {
      const m = await loadVariant((dir) => replaceIn(dir, "registry.yaml", "  web: v1\n", ""));
      expect(error(m, /client\/web is not loaded: registry\.yaml does not list it under clients/)?.severity).toBe("error");
    });
  });

  it("wants the folder to match the major of version:", async () => {
    const m = await loadVariant((dir) => replaceIn(dir, V1, "version: 1.1.3", "version: 3.0.0"));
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
    expect(messages(m).join("\n")).toMatch(/v\d and v\d of Register student are both served and both start from/);
    const draft = await loadVariant(async (dir) => {
      await replaceIn(dir, V2, "contract: v2", "contract: v1");
      await replaceIn(dir, V1, "status: deprecated", "status: draft");
      await replaceIn(dir, V1, "sunset: 2027-06-30", "");
      await replaceIn(dir, CONTRACT_V1, "deprecated: true", "deprecated: false");
    });
    expect(messages(draft).join("\n")).not.toMatch(/both served/);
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
    expect(md).toMatch(/`student\/student\/register` 2\.0\.4 default/);
    expect(md).toMatch(/- Default line named in: `architecture\/platforms\/student\/services\/student\/service\.yaml → features\.register`/);
    const pinned = await loadVariant((dir) => replaceIn(dir, PAY, "to: student/student\n", "to: student/student/register@v1\n"));
    expect(featureBrief(pinned, "student/student/register@v1").gaps.map((g) => g.kind)).toContain("deprecated-has-callers");
  });

  it("starts a major line as a draft copy that still passes check; --default rewrites the parent's map", async () => {
    await inCopy(async () => {}, async (dir) => {
      const made = version({ root: dir, address: "student/student/register", major: true });
      expect(made.map((c) => c.path)).toEqual([`${REG}/v3/feature.yaml`]);
      const text = await readFile(path.join(dir, REG, "v3/feature.yaml"), "utf8");
      expect(text).toMatch(/^version: 3\.0\.0$/m);
      expect(text).toMatch(/^status: draft/m);
      const m = await load(dir);
      expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      expect((m.entities["student/student/register@v3"] as Feature).status).toBe("draft");

      // A draft cannot be the default; status current is no longer a status.
      expect(() => version({ root: dir, address: "student/student/register@v3", makeDefault: true })).toThrow(/is draft, so it cannot be the default/);
      expect(() => version({ root: dir, address: "student/student/register@v3", status: "current" })).toThrow(/named in .*service\.yaml \(features: register\).*--default/);
      // Served next to v2, it needs its own operation: the next contract line.
      version({ root: dir, address: "student/student", contract: true });
      await replaceIn(dir, `${REG}/v3/feature.yaml`, "contract: v2", "contract: v3");
      version({ root: dir, address: "student/student/register@v3", status: "live" });
      expect(version({ root: dir, address: "student/student/register@v3", makeDefault: true }).map((c) => c.path)).toEqual([SERVICE]);
      expect(await readFile(path.join(dir, SERVICE), "utf8")).toMatch(/^ {2}register: v3$/m);
      expect(await readFile(path.join(dir, V2), "utf8")).toMatch(/^status: live/m);
      const after = await load(dir);
      expect((after.entities["student/student/register"] as Feature).major).toBe(3);
      expect(versionDiags(after)).toEqual([]);
    });
  });

  it("lists the calls that move when another line becomes the default, and can pin them to the old line", async () => {
    await inCopy(
      async (dir) => {
        await replaceIn(dir, PAY, "to: student/student\n", "to: student/student/register\n");
        version({ root: dir, address: "student/student/register", major: true });
      },
      async (dir) => {
        const { from, calls } = await movingCalls(dir, "student/student/register@v3");
        expect(from).toBe(2);
        expect(calls).toEqual([{ file: PAY, line: 33, ref: "student/student/register", from: "fees/payments/create-payment", step: "check-student", to: "student/student/register" }]);
        // The line that is already current moves nothing.
        expect((await movingCalls(dir, "student/student/register@v2")).calls).toEqual([]);

        version({ root: dir, address: "student/student/register@v3", status: "live" });
        version({ root: dir, address: "student/student/register@v3", makeDefault: true, pin: calls });
        expect(await readFile(path.join(dir, PAY), "utf8")).toMatch(/^ {10}- to: student\/student\/register@v2$/m);
        expect((await movingCalls(dir, "student/student/register@v2")).calls).toEqual([]);
        const m = await load(dir);
        const step = (m.entities["fees/payments/create-payment"] as Feature).steps.find((st) => st.id === "check-student")!;
        expect(step.calls[0].to).toBe("student/student/register@v2");
      },
    );
  });

  describe("a new line that changes only the process keeps the contract", () => {
    const V3 = `${REG}/v3/feature.yaml`;
    const contracts = async (dir: string) => Object.fromEntries(await Promise.all((await fg("platforms/*/services/*/contracts/**/*", { cwd: dir })).sort().map(async (f) => [f, await readFile(path.join(dir, f), "utf8")])));
    /** v3 as a draft copy of v2 with one step changed: same entry, same contract line. */
    const processOnly = async (dir: string) => {
      version({ root: dir, address: "student/student/register", major: true });
      await replaceIn(dir, V3, "label: Publish event", "label: Publish events");
    };

    it("lets the draft share the entry, and says how to replace the old line when it goes live", async () => {
      await inCopy(processOnly, async (dir) => {
        expect((await load(dir)).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
        version({ root: dir, address: "student/student/register@v3", status: "live" });
        const d = (await load(dir)).diagnostics.find((x) => x.message.includes("are both served and both start from"))!;
        expect(d.message).toBe("v3 and v2 of Register student are both served and both start from POST /students in contract line v2: one operation has one handler.");
        expect(d.hint).toContain("If only the process changed and callers see nothing new, the contract stays as it is");
        expect(d.hint).toContain("npm run versions -- student/student/register@v3 --replace (makes it the default and archives v2)");
      });
    });

    it("--replace makes the new line live and the default and archives the old one, leaving the contract as it was", async () => {
      await inCopy(processOnly, async (dir) => {
        const before = await contracts(dir);
        const changed = version({ root: dir, address: "student/student/register@v3", replace: true });
        expect(changed.map((c) => c.path).sort()).toEqual([SERVICE, V2, V3].sort());
        expect(await readFile(path.join(dir, V3), "utf8")).toMatch(/^status: live/m);
        expect(await readFile(path.join(dir, V2), "utf8")).toMatch(/^status: archived/m);
        expect(await readFile(path.join(dir, SERVICE), "utf8")).toMatch(/^ {2}register: v3$/m);
        expect(await contracts(dir)).toEqual(before);
        const m = await load(dir);
        expect((m.entities["student/student/register"] as Feature).major).toBe(3);
        expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
        expect(versionDiags(m)).toEqual([]);
      });
    });

    it("--replace refuses a line callers can tell apart, and a line that is already the default", async () => {
      await inCopy(processOnly, async (dir) => {
        expect(() => version({ root: dir, address: "student/student/register@v2", replace: true })).toThrow(/is already the default line/);
        version({ root: dir, address: "student/student", contract: true });
        await replaceIn(dir, V3, "contract: v2", "contract: v3");
        expect(() => version({ root: dir, address: "student/student/register@v3", replace: true })).toThrow(
          /v3 starts from http registerStudent \(contract line v3\), v2 from http registerStudent \(contract line v2\): callers see a change, so serve the two side by side/,
        );
        expect(() => version({ root: dir, address: "student/res/student-db@v1", replace: true })).toThrow(/--replace is for a feature line/);
      });
    });

    it("finds references pinned to the line --replace archives, and moves them to the new one", async () => {
      await inCopy(
        async (dir) => {
          await replaceIn(dir, PAY, "to: student/student\n", "to: student/student/register@v2\n");
          await processOnly(dir);
        },
        async (dir) => {
          const pinned = await pinnedCalls(dir, "student/student/register", 2);
          expect(pinned.map((c) => `${c.from} ${c.step} ${c.ref}`)).toEqual(["fees/payments/create-payment check-student student/student/register@v2"]);
          version({ root: dir, address: "student/student/register@v3", replace: true, unpin: pinned });
          expect(await readFile(path.join(dir, PAY), "utf8")).toMatch(/^ {10}- to: student\/student\/register$/m);
          const step = ((await load(dir)).entities["fees/payments/create-payment"] as Feature).steps.find((st) => st.id === "check-student")!;
          expect(step.calls[0].to).toBe("student/student/register");
        },
      );
    });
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

  it("starts and promotes lines of a resource the same way", async () => {
    await inCopy(async () => {}, async (dir) => {
      const made = version({ root: dir, address: "school/res/roster-db", major: true });
      expect(made.map((c) => c.path)).toEqual(["platforms/school/resources/roster-db/v2/resource.yaml"]);
      version({ root: dir, address: "school/res/roster-db@v2", status: "live" });
      const { calls } = await movingCalls(dir, "school/res/roster-db@v2");
      // A service's declared use moves too, not only calls from steps.
      expect(calls.some((c) => c.step === "uses")).toBe(true);
      version({ root: dir, address: "school/res/roster-db@v2", makeDefault: true, pin: calls });
      const m = await load(dir);
      expect((m.entities["school/res/roster-db"] as { major: number }).major).toBe(2);
      expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      for (const c of calls) expect((await readFile(path.join(dir, c.file), "utf8")).split("\n")[c.line - 1]).toMatch(/@v1/);
    });
  });

  it("copies a library line with its functions, and pins a function call on the library", async () => {
    await inCopy(async () => {}, async (dir) => {
      const made = version({ root: dir, address: "lib/shared", major: true }).map((c) => c.path).sort();
      expect(made).toEqual(["libraries/shared/v3/functions/normalize-email.yaml", "libraries/shared/v3/functions/validate-uuid.yaml", "libraries/shared/v3/library.yaml"]);
      version({ root: dir, address: "lib/shared@v3", status: "live" });
      const { from, calls } = await movingCalls(dir, "lib/shared@v3");
      expect([from, calls.length > 0]).toEqual([2, true]);
      version({ root: dir, address: "lib/shared@v3", makeDefault: true, pin: calls });
      expect(await readFile(path.join(dir, calls[0].file), "utf8")).toMatch(/lib\/shared@v2\/(validate-uuid|normalize-email)/);
      const m = await load(dir);
      expect(m.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    });
  });

  it("migrates once: running it on the migrated sample moves nothing", async () => {
    await inCopy(async () => {}, async (dir) => expect(await migrateVersions(dir)).toEqual([]));
  });

  it("migrates a flat feature into its version folder, with status live", async () => {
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

describe("--release: v0 becomes v1", () => {
  const files = (dir: string) => fg.sync("**/*", { cwd: dir }).sort();
  const errors = (m: Model) => m.diagnostics.filter((d) => d.severity === "error").map((d) => d.message);

  it("moves a feature and its contract, with the parent's entry and the contract each feature names", async () => {
    await inCopy(async (dir) => { await scaffold({ kind: "feature", address: "billing/invoices/send", root: dir, entry: "http:post", createParent: true, draft: true }); }, async (dir) => {
      const F = "platforms/billing/services/invoices";
      await replaceIn(dir, `${F}/features/send/v0/feature.yaml`, /^summary:/m, "contract: v0\nsummary:");
      const made = version({ root: dir, address: "billing/invoices/send", release: true });
      expect(made).toContainEqual({ path: `${F}/features/send/v0/feature.yaml`, action: "removed" });
      version({ root: dir, address: "billing/invoices", contract: true, release: true });
      expect(files(dir).filter((f) => f.startsWith(F))).toEqual([`${F}/contracts/v1/api.openapi.yaml`, `${F}/features/send/v1/feature.yaml`, `${F}/service.yaml`]);
      const text = await readFile(path.join(dir, `${F}/features/send/v1/feature.yaml`), "utf8");
      expect(text).toMatch(/^version: 1\.0\.0$/m);
      expect(text).toMatch(/^status: live/m);
      expect(text).toMatch(/^contract: v1$/m);
      expect(await readFile(path.join(dir, `${F}/contracts/v1/api.openapi.yaml`), "utf8")).toMatch(/version: ["']?1\.0\.0/);
      const m = await load(dir);
      expect(errors(m)).toEqual([]);
      expect(m.entities["billing/invoices/send"]).toMatchObject({ major: 1, status: "current", version: "1.0.0" });
    });
  });

  it("takes references pinned to @v0 along, and the empty folder away", async () => {
    await inCopy(
      async (dir) => {
        await scaffold({ kind: "feature", address: "student/student/lookup", root: dir, entry: "http:get" });
        await replaceIn(dir, PAY, "to: student/student\n", "to: student/student/lookup@v0\n");
      },
      async (dir) => {
        version({ root: dir, address: "student/student/lookup@v0", release: true, repin: await pinnedCalls(dir, "student/student/lookup", 0) });
        expect(await readFile(path.join(dir, PAY), "utf8")).toMatch(/- to: student\/student\/lookup@v1$/m);
        expect(fg.sync("platforms/student/services/student/features/lookup/*", { cwd: dir, onlyDirectories: true })).toEqual(["platforms/student/services/student/features/lookup/v1"]);
        expect(errors(await load(dir))).toEqual([]);
      },
    );
  });

  it("moves the code links, writes nothing on --dry-run, and refuses what is not a lone v0", async () => {
    const base = await mkdtemp(path.join(tmpdir(), "registry-"));
    const dir = path.join(base, "architecture");
    try {
      await cp(SAMPLE, dir, { recursive: true });
      await scaffold({ kind: "feature", address: "student/student/lookup", root: dir, entry: "http:get" });
      setLink(dir, "../code-map/x.yaml", "student/student/lookup@v0#validate-input", ["src/a.ts#run"]);
      setLink(dir, "../code-map/x.yaml", "student/student/lookup@v0", ["src/a.ts"]);
      const before = files(dir);
      version({ root: dir, address: "student/student/lookup", release: true, dryRun: true });
      expect(files(dir)).toEqual(before);
      version({ root: dir, address: "student/student/lookup", release: true });
      const map = await readFile(path.join(base, "code-map/x.yaml"), "utf8");
      expect(map).toContain("student/student/lookup@v1#validate-input: src/a.ts#run");
      expect(map).toContain("student/student/lookup@v1: src/a.ts");
      expect(map).not.toContain("@v0");
      expect(() => version({ root: dir, address: "student/student/lookup", release: true })).toThrow(/has no v0 line to release\. Lines: v1/);
      expect(() => version({ root: dir, address: "student/student/register@v2", release: true })).toThrow(/turns v0 into v1/);
      expect(() => version({ root: dir, address: "student/student", contract: true, release: true })).toThrow(/has no v0 line to release/);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe("pages with several lines", () => {
  it("lists each feature once on its service page, for the line the service loads, with a version tag", async () => {
    const { pageView } = await import("@/core/page");
    const m = await loadVariant(async () => {});
    const list = pageView(m, { view: "service", platform: "student", service: "student" })!.lists.find((l) => l.title.startsWith("Features"))!;
    expect(list.title).toBe("Features (3)");
    const register = list.cards.filter((c) => c.title.startsWith("Register student"));
    expect(register.map((c) => [c.title, c.sub])).toEqual([["Register student", "HTTP · POST /students · v2 · 2 versions"]]);
    // The feature page still switches between them.
    const feature = pageView(m, { view: "feature", platform: "student", service: "student", feature: "register" })!;
    expect(feature.lists.find((l) => l.title.startsWith("Versions"))?.cards.map((c) => c.title)).toEqual(["v1", "v2 (this page)"]);
    expect(feature.lists.find((l) => l.title === "Other features")!.cards.map((c) => c.key)).not.toContain("student/student/register@v1");
  });

  it("names where the default is set in the details of a feature, resource, library and client", async () => {
    const { infoOf } = await import("@/core/graph/info");
    const m = await loadVariant(async () => {});
    const row = (a: string) => Object.fromEntries(infoOf(m, m.entities[a]).rows ?? [])["Default named in"];
    expect(row("student/student/register")).toBe("architecture/platforms/student/services/student/service.yaml → features.register");
    expect(row("school/res/roster-db")).toBe("architecture/platforms/school/platform.yaml → resources.roster-db");
    expect(row("lib/shared")).toBe("architecture/registry.yaml → libraries.shared");
    expect(row("client/web")).toBe("architecture/registry.yaml → clients.web");
  });
});

describe("library lines in the catalogue", () => {
  it("lists only the default line's functions", async () => {
    const { functionCatalogue } = await import("@/core/page");
    const m = await inCopy(async (dir) => {
      version({ root: dir, address: "lib/shared", major: true });
    }, load);
    expect(m.entities["lib/shared@v3/validate-uuid"]).toBeDefined();
    const keys = functionCatalogue(m).owners.flatMap((o) => o.functions.map((f) => f.key));
    expect(keys).toContain("lib/shared/validate-uuid");
    expect(keys.filter((k) => k.includes("@v"))).toEqual([]);
  });
});

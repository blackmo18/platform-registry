import { expect, test, type Page } from "@playwright/test";

const FEATURE = "/platform/school/service/roster/feature/enroll";

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}
const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);
const selected = (page: Page) => page.locator(".bx.sel");

test("every level of the URL loads without errors", async ({ page }) => {
  const errors = watchErrors(page);
  for (const url of ["/", "/platform/school", "/platform/school/service/roster", FEATURE, "/platform/student/service/student/function/build-student-record", "/library/shared/function/validate-uuid", "/functions"]) {
    await page.goto(url);
    await expect(page.locator(".top")).toBeVisible();
    if (url !== "/functions") await expect(page.locator(".react-flow__node").first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("every node id on a page is unique and typed", async ({ page }) => {
  for (const url of ["/", "/platform/school", "/platform/student/service/student", FEATURE]) {
    await page.goto(url);
    await expect(page.locator("[data-node-id]").first()).toBeVisible();
    const ids = await page.locator("[data-node-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-node-id")!));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^(platform|service|feature|client|library|fn|dep|event|missing|group|process|call|api|input|output)(:|$)/);
  }
});

test.describe("the hash selects and highlights a node", () => {
  for (const [hash, label] of [
    ["process:check-school", "2. Check school"],
    ["call:check-school:schools", "Schools Service"],
    ["dep:school/res/roster-db", "Roster DB"],
    ["fn:lib/shared/validate-uuid", "validateUuid"],
  ]) {
    test(`#${hash}`, async ({ page }) => {
      await page.goto(`${FEATURE}#${hash}`);
      await expect(selected(page)).toHaveCount(1);
      await expect(selected(page)).toHaveAttribute("data-node-id", hash);
      await expect(page.locator(".dh strong")).toHaveText(label);
      await expect(page.locator(".bx.dim").first()).toBeVisible();
    });
  }

  test("an old-style #process_2_check-school link is rewritten to #process:check-school", async ({ page }) => {
    await page.goto(`${FEATURE}#process_2_check-school`);
    await expect(selected(page)).toHaveAttribute("data-node-id", "process:check-school");
    await expect(page).toHaveURL(/#process:check-school$/);
  });

  test("a step lights the dependencies it calls", async ({ page }) => {
    await page.goto(`${FEATURE}#process:save-enrollment`);
    await expect(node(page, "dep:school/res/roster-db")).toHaveClass(/near/);
    await expect(node(page, "dep:school/schools")).toHaveClass(/dim/);
  });
});

test("clicking a node updates the hash without navigating", async ({ page }) => {
  await page.goto("/platform/school");
  await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
  await node(page, "service:school/admins").click();
  await expect(page).toHaveURL(/\/platform\/school#service:school\/admins$/);
  await expect(selected(page)).toHaveAttribute("data-node-id", "service:school/admins");
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
  await expect(page.locator(".conns")).toContainText("Admin DB");
});

test("⌘K search jumps to a step on another page", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.locator(".palette input")).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.locator(".palette input").fill("check school enroll");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/feature\/enroll#process:check-school$/);
  await expect(selected(page)).toHaveAttribute("data-node-id", "process:check-school");
});

test("Copy link copies the URL with the selected node", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`${FEATURE}#process:check-school`);
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/#process:check-school$/);
});

test("Re-arrange glides a dragged box back to its place", async ({ page }) => {
  await page.goto("/platform/school/service/roster");
  const box = node(page, "client:school-portal");
  const before = (await box.boundingBox())!;
  await page.mouse.move(before.x + 40, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x + 140, before.y + 120, { steps: 8 });
  await page.mouse.up();
  expect((await box.boundingBox())!.y).not.toBeCloseTo(before.y, 0);
  await page.getByRole("button", { name: "Re-arrange" }).click();
  await page.waitForTimeout(700);
  const after = (await box.boundingBox())!;
  expect(Math.abs(after.x - before.x)).toBeLessThan(3);
  expect(Math.abs(after.y - before.y)).toBeLessThan(3);
});

test("folding a branch keeps the zoom and only fades in new boxes", async ({ page }) => {
  await page.goto(FEATURE);
  await expect(node(page, "output:fields")).toBeVisible();
  const viewport = () => page.locator(".react-flow__viewport").getAttribute("style");
  const before = await viewport();
  await node(page, "output").click();
  await expect(node(page, "output:fields")).toHaveCount(0);
  expect(await viewport()).toBe(before);
  await node(page, "output").click();
  await expect(node(page, "output:fields")).toBeVisible();
  await expect(page.locator(".react-flow__node.enter")).toHaveCount(1);
});

test("essential functions get their special node", async ({ page }) => {
  await page.goto(FEATURE);
  const fn = node(page, "fn:lib/shared/validate-uuid");
  await expect(fn).toHaveClass(/essential/);
  await expect(fn).toContainText("Essential function");
  await expect(node(page, "call:validate-input:validate-uuid").locator(".star")).toBeVisible();
});

test("an unknown address shows suggestions", async ({ page }) => {
  // The page shell streams before the lookup fails, so the status can be 200; the content is the not-found page.
  await page.goto("/platform/schol");
  await expect(page.getByRole("heading", { name: "Nothing at this address" })).toBeVisible();
  await expect(page.getByRole("link", { name: "School Directory Platform" }).last()).toBeVisible();
});

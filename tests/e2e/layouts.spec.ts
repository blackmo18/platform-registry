import { expect, test, type Page } from "@playwright/test";

const PLATFORM = "/platform/school";
const FEATURE = "/platform/school/service/roster/feature/enroll";
const KEY = (page: string) => `platform-registry-layout:${page}`;
const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);
const state = (page: Page) => page.getByTestId("layout-state");
/** A moving place can be compared while a view is still gliding to its fit, so wait until it stops. */
async function settled(page: Page, id: string) {
  const l = node(page, id);
  await expect(l).toBeVisible();
  let last = (await l.boundingBox())!;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(100);
    const now = (await l.boundingBox())!;
    if (Math.abs(now.x - last.x) < 0.5 && Math.abs(now.y - last.y) < 0.5) return now;
    last = now;
  }
  return last;
}
/** Drags a box by (dx, dy) in `steps` mouse moves; returns its place before the drag. */
async function drag(page: Page, id: string, dx: number, dy: number, steps = 8) {
  const before = await settled(page, id);
  await page.mouse.move(before.x + 40, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x + 40 + dx, before.y + 20 + dy, { steps });
  await page.mouse.up();
  return before;
}
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), KEY(key));
/** Ids of every node drawn on the page. */
async function idsOf(page: Page) {
  await expect(page.locator("[data-node-id]").first()).toBeVisible();
  await page.waitForTimeout(300);
  return page.locator(".react-flow__node").evaluateAll((els) => els.map((e) => e.getAttribute("data-id")!));
}
const near = (a: number, b: number, tol = 3) => Math.abs(a - b) <= tol;

test("a dragged box stays after a reload, and the bar says Draft (platform page)", async ({ page }) => {
  await page.goto(PLATFORM);
  await expect(state(page)).toHaveAttribute("data-state", "auto");
  const before = await drag(page, "service:school/roster", 120, 90);
  await expect(state(page)).toHaveAttribute("data-state", "draft");
  await expect.poll(() => stored(page, "school")).not.toBeNull();
  const dragged = await settled(page, "service:school/roster");
  await page.reload();
  const after = await settled(page, "service:school/roster");
  expect(near(after.x, dragged.x)).toBe(true);
  expect(near(after.y, dragged.y)).toBe(true);
  expect(Math.abs(after.y - before.y)).toBeGreaterThan(20);
  await expect(state(page)).toHaveAttribute("data-state", "draft");
});

test("a dragged box stays after a reload on a feature page", async ({ page }) => {
  await page.goto(FEATURE);
  await drag(page, "process:check-school", 0, 140);
  await expect.poll(() => stored(page, "school/roster/enroll")).not.toBeNull();
  const dragged = await settled(page, "process:check-school");
  await page.reload();
  const after = await settled(page, "process:check-school");
  expect(near(after.x, dragged.x)).toBe(true);
  expect(near(after.y, dragged.y)).toBe(true);
  await expect(state(page)).toHaveAttribute("data-state", "draft");
});

test("Discard returns the box to its automatic place and removes the draft", async ({ page }) => {
  await page.goto(PLATFORM);
  const before = await drag(page, "service:school/roster", 120, 90);
  await expect.poll(() => stored(page, "school")).not.toBeNull();
  await page.getByTestId("layout-discard").click();
  await page.waitForTimeout(700);
  const after = await settled(page, "service:school/roster");
  expect(near(after.x, before.x)).toBe(true);
  expect(near(after.y, before.y)).toBe(true);
  await expect(state(page)).toHaveAttribute("data-state", "auto");
  await expect.poll(() => stored(page, "school")).toBeNull();
});

test("Re-arrange returns to the automatic layout and keeps a draft", async ({ page }) => {
  await page.goto(PLATFORM);
  const before = await drag(page, "service:school/roster", 120, 90);
  await page.getByTestId("layout-rearrange").click();
  await page.waitForTimeout(700);
  const after = await settled(page, "service:school/roster");
  expect(near(after.x, before.x)).toBe(true);
  expect(near(after.y, before.y)).toBe(true);
  await expect(state(page)).toHaveAttribute("data-state", "draft");
  await expect.poll(async () => JSON.parse((await stored(page, "school")) ?? "{}").auto).toBe(true);
  // Nothing saved to remove, so there is nothing to Save either.
  await expect(page.getByTestId("layout-save")).toHaveCount(0);
  await page.reload();
  const reloaded = await settled(page, "service:school/roster");
  expect(near(reloaded.y, before.y)).toBe(true);
});

test("a drag on one page does not move another page", async ({ page }) => {
  await page.goto("/platform/student");
  const first = await idsOf(page);
  const untouched = await settled(page, first.find((i) => i.startsWith("service:"))!);
  await page.goto(PLATFORM);
  await drag(page, "service:school/roster", 120, 90);
  await expect.poll(() => stored(page, "school")).not.toBeNull();
  expect(await stored(page, "student")).toBeNull();
  await page.goto("/platform/student");
  await expect(state(page)).toHaveAttribute("data-state", "auto");
  const again = await settled(page, first.find((i) => i.startsWith("service:"))!);
  expect(near(again.x, untouched.x)).toBe(true);
  expect(near(again.y, untouched.y)).toBe(true);
});

test("a draft naming an unknown box still draws the page", async ({ page }) => {
  await page.goto(PLATFORM);
  const ids = await idsOf(page);
  await page.evaluate(([k, ids]) => localStorage.setItem(k, JSON.stringify({ pins: { "service:school/gone": { x: 5, y: 5 }, [ids[0]]: { x: 0, y: 0 } }, seen: ids, base: null })), [KEY("school"), ids] as const);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.reload();
  await expect.poll(async () => (await idsOf(page)).length).toBe(ids.length);
  await expect(state(page)).toHaveAttribute("data-state", "draft");
  await expect(page.getByTestId("layout-note-added")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a draft made before a box existed shows the new-box note", async ({ page }) => {
  await page.goto(PLATFORM);
  const ids = await idsOf(page);
  const missing = ids[ids.length - 1];
  await page.evaluate(([k, ids, missing]) => localStorage.setItem(k, JSON.stringify({ pins: { [ids[0]]: { x: 0, y: 0 } }, seen: ids.filter((i) => i !== missing), base: null })), [KEY("school"), ids, missing] as const);
  await page.reload();
  await expect(page.getByTestId("layout-note-added")).toContainText("1 new box placed automatically");
  // Re-arrange in the note goes to the automatic layout, which has nothing new to report.
  await page.getByTestId("layout-note-added").getByRole("button", { name: "Re-arrange" }).click();
  await expect(page.getByTestId("layout-note-added")).toHaveCount(0);
});

test("a draft that started from another saved layout says so, and Discard clears it", async ({ page }) => {
  await page.goto(PLATFORM);
  const ids = await idsOf(page);
  await page.evaluate(([k, ids]) => localStorage.setItem(k, JSON.stringify({ pins: { [ids[0]]: { x: 0, y: 0 } }, seen: ids, base: "0123456789abcdef" })), [KEY("school"), ids] as const);
  await page.reload();
  const note = page.getByTestId("layout-note-changed");
  await expect(note).toContainText("The saved layout changed since this draft");
  await note.getByRole("button", { name: "Discard" }).click();
  await expect(state(page)).toHaveAttribute("data-state", "auto");
});

test("Save is switched off outside npm run dev", async ({ page }) => {
  await page.goto(PLATFORM);
  await drag(page, "service:school/roster", 120, 90);
  const save = page.getByTestId("layout-save");
  await expect(save).toBeDisabled();
  await expect(save).toHaveAttribute("title", "Saving needs npm run dev");
});

test("a page with a draft draws its boxes in place from the first visible frame", async ({ page }) => {
  const id = "service:school/roster";
  await page.goto(PLATFORM);
  await idsOf(page);
  const other = "client:school-portal";
  /** Where the box sits relative to another one: unchanged by the view's own fitting. */
  const apart = async () => {
    const [a, b] = [await settled(page, id), await settled(page, other)];
    return { x: a.x - b.x, y: a.y - b.y };
  };
  // Make a real draft by dragging, then move its pin far away, so the seed has the parent and sizes the app writes.
  await drag(page, id, 10, 10);
  await expect.poll(() => stored(page, "school")).not.toBeNull();
  const made = JSON.parse((await stored(page, "school"))!);
  made.pins[id].x += 400;
  made.pins[id].y += 300;
  const seed = JSON.stringify(made);
  await page.getByTestId("layout-discard").click();
  await expect.poll(() => stored(page, "school")).toBeNull();
  await page.waitForTimeout(700);
  const auto = await apart();
  await page.addInitScript(([k, v, id]) => {
    localStorage.setItem(k, v);
    // Sample the box every frame: where it is, and whether it can be seen.
    const samples: { shown: boolean; x: number; y: number }[] = [];
    (window as unknown as { __samples: typeof samples }).__samples = samples;
    const tick = () => {
      const el = document.querySelector(`[data-node-id="${id}"]`);
      if (el) {
        const r = el.getBoundingClientRect();
        const shown = getComputedStyle(el.closest(".react-flow__node") ?? el).visibility !== "hidden" && getComputedStyle(el).opacity !== "0";
        samples.push({ shown, x: r.x, y: r.y });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [KEY("school"), seed, id] as const);
  await page.reload();
  const final = await settled(page, id);
  await page.waitForTimeout(600);
  const samples = await page.evaluate(() => (window as unknown as { __samples: { shown: boolean; x: number; y: number }[] }).__samples);
  const visible = samples.filter((s) => s.shown);
  expect(visible.length).toBeGreaterThan(0);
  // The first frame it can be seen at is already the pinned place: no jump from the automatic one.
  expect(near(visible[0].x, final.x, 2) && near(visible[0].y, final.y, 2), JSON.stringify({ first: visible[0], final })).toBe(true);
  const pinned = await apart();
  expect(Math.abs(pinned.x - auto.x) + Math.abs(pinned.y - auto.y)).toBeGreaterThan(50);
});

test("no draft is written while dragging, one after the drop", async ({ page }) => {
  await page.addInitScript((prefix) => {
    const writes: string[] = [];
    (window as unknown as { __writes: string[] }).__writes = writes;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.startsWith(prefix)) writes.push(k);
      return set.call(this, k, v);
    };
  }, "platform-registry-layout:");
  await page.goto(PLATFORM);
  const writes = () => page.evaluate(() => (window as unknown as { __writes: string[] }).__writes.length);
  const at = await settled(page, "service:school/roster");
  await page.mouse.move(at.x + 40, at.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x + 240, at.y + 140, { steps: 40 });
  await page.waitForTimeout(600); // longer than the write delay: still held, still nothing written
  expect(await writes()).toBe(0);
  await page.mouse.up();
  await expect.poll(writes).toBe(1);
  await page.waitForTimeout(800);
  expect(await writes()).toBe(1);
});

test("the layout panel keeps the state and every button on one row", async ({ page }) => {
  await page.goto(PLATFORM);
  await expect(state(page)).toHaveAttribute("data-state", "auto");
  await drag(page, "service:school/roster", 60, 60);
  await expect(state(page)).toHaveAttribute("data-state", "draft");
  const boxes = await Promise.all(["layout-state", "layout-rearrange", "layout-save", "layout-discard"].map((t) => page.getByTestId(t).boundingBox()));
  const mid = (b: { y: number; height: number } | null) => b!.y + b!.height / 2;
  for (const b of boxes.slice(1)) expect(Math.abs(mid(b) - mid(boxes[0]))).toBeLessThan(3);
  expect(boxes[0]!.x + boxes[0]!.width).toBeLessThanOrEqual(boxes[1]!.x);
});

test("a box dropped on another pushes it clear, and both are kept there", async ({ page }) => {
  await page.goto("/");
  await drag(page, "platform:school", 160, 40);
  await expect.poll(() => stored(page, "home")).not.toBeNull();
  const covering = () => page.evaluate(() => {
    const boxes = [...document.querySelectorAll(".react-flow__node-box")].map((e) => e.getBoundingClientRect());
    return boxes.filter((a, i) => boxes.slice(i + 1).some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length;
  });
  await expect.poll(covering).toBe(0);
  const at = await settled(page, "platform:school");
  await page.reload();
  const again = await settled(page, "platform:school");
  expect(Math.abs(again.x - at.x)).toBeLessThan(2);
  expect(Math.abs(again.y - at.y)).toBeLessThan(2);
});

test("what is opened and folded stays after a reload, and Re-arrange keeps it", async ({ page }) => {
  await page.goto("/platform/fees/service/payments/feature/create-payment");
  const fold = (id: string) => node(page, id).locator(".cnt").click();
  await settled(page, "uses:student");
  await fold("uses:student");
  await expect(node(page, "uses:student/student")).toBeVisible();
  await fold("api");
  await expect(node(page, "api:endpoint")).toHaveCount(0);
  await expect(state(page)).toHaveAttribute("data-state", "draft");
  await expect(page.getByTestId("layout-save")).toBeVisible();
  await expect.poll(() => stored(page, "fees/payments/create-payment")).toContain('"api":false');
  const check = async () => {
    await expect(node(page, "uses:student/student")).toBeVisible();
    await expect(node(page, "api:endpoint")).toHaveCount(0);
  };
  await page.reload();
  await check();
  await page.getByTestId("layout-rearrange").click();
  await check();
  // Back at how the page starts, there is nothing to keep.
  await settled(page, "uses:student");
  await fold("api");
  await fold("uses:student");
  await expect(state(page)).toHaveAttribute("data-state", "auto");
  await expect.poll(() => stored(page, "fees/payments/create-payment")).toBeNull();
});

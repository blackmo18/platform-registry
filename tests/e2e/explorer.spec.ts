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
/** The box of a node once it stops moving (the view animates when a node is selected). */
async function settled(l: ReturnType<Page["locator"]>) {
  let last = (await l.boundingBox())!;
  for (let i = 0; i < 40; i++) {
    await l.page().waitForTimeout(100);
    const now = (await l.boundingBox())!;
    if (Math.abs(now.x - last.x) < 0.5 && Math.abs(now.y - last.y) < 0.5 && Math.abs(now.width - last.width) < 0.5) return now;
    last = now;
  }
  return last;
}
/** Clicks a point of the canvas that nothing is drawn over (the legend sits in its top-left corner). */
async function clickEmptyCanvas(page: Page) {
  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  for (let y = pane.y + pane.height - 60; y > pane.y + 60; y -= 40)
    for (let x = pane.x + 80; x < pane.x + pane.width - 80; x += 60) {
      const bare = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.classList.contains("react-flow__pane") ?? false, [x, y]);
      if (bare) return page.mouse.click(x, y);
    }
  throw new Error("No empty point on the canvas to click");
}
/** Lines on the home page: platform to platform, client to platform, platform to library. */
const HOME_LINES = 12;
const labelToggle = (page: Page) => page.getByRole("checkbox", { name: "Show connection labels" });

test("every level of the URL loads without errors", async ({ page }) => {
  const errors = watchErrors(page);
  for (const url of ["/", "/platform/school", "/platform/school/service/roster", FEATURE, "/platform/student/service/student/function/build-student-record", "/library/shared/function/validate-uuid", "/functions"]) {
    await page.goto(url);
    // While the page streams in, the loading view's header can still be there next to the real one.
    await expect(page.locator(".loading")).toHaveCount(0);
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
    for (const id of ids) expect(id).toMatch(/^(platform|service|feature|client|library|fn|dep|event|missing|group|process|uses|api|input|output)(:|$)/);
  }
});

test.describe("the hash selects and highlights a node", () => {
  for (const [hash, label] of [
    ["process:check-school", "2. Check school"],
    ["uses:school/schools", "Schools Service"],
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
  // Wait until the box is drawn and the view has settled before measuring it.
  await expect(box).toBeVisible();
  await page.waitForTimeout(400);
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

test("highlighting or de-highlighting a node on a feature page does not rearrange dragged nodes", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  const box = node(page, "uses:school");
  await expect(box).toBeVisible();
  await page.waitForTimeout(400);
  const initial = (await box.boundingBox())!;

  // Drag the node to a new position.
  await page.mouse.move(initial.x + 40, initial.y + 20);
  await page.mouse.down();
  // Left and down: to the right, the details box that opens on selecting would cover it.
  await page.mouse.move(initial.x - 40, initial.y + 100, { steps: 8 });
  await page.mouse.up();
  // Dropped on another box, it first slides clear.
  const dragged = await settled(box);
  expect(Math.abs(dragged.y - initial.y)).toBeGreaterThan(20);

  // Highlighting the node must keep it where it was dragged.
  await box.click();
  await expect(selected(page)).toHaveAttribute("data-node-id", "uses:school");
  await page.waitForTimeout(500);
  const afterHighlight = (await box.boundingBox())!;
  expect(Math.abs(afterHighlight.x - dragged.x)).toBeLessThan(3);
  expect(Math.abs(afterHighlight.y - dragged.y)).toBeLessThan(3);

  // Clicking the canvas to de-highlight must also keep it in place.
  await clickEmptyCanvas(page);
  await expect(selected(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  const afterClear = (await box.boundingBox())!;
  expect(Math.abs(afterClear.x - dragged.x)).toBeLessThan(3);
  expect(Math.abs(afterClear.y - dragged.y)).toBeLessThan(3);

  // Highlighting another node and dragging while highlighted, then clearing, also preserves positions.
  await box.click();
  await expect(selected(page)).toHaveAttribute("data-node-id", "uses:school");
  // Selecting fits the node's connections in view, so the box moves and may shrink: grab its centre once it stops.
  const lit = await settled(box);
  await page.mouse.move(lit.x + lit.width / 2, lit.y + lit.height / 2);
  await page.mouse.down();
  await page.mouse.move(lit.x + lit.width / 2, lit.y + lit.height / 2 + 70, { steps: 8 });
  await page.mouse.up();
  // Dropped on another box, it first slides clear.
  const draggedWhileLit = await settled(box);
  expect(Math.abs(draggedWhileLit.y - lit.y)).toBeGreaterThan(20);
  await clickEmptyCanvas(page);
  await expect(selected(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  const afterSecondClear = (await box.boundingBox())!;
  expect(Math.abs(afterSecondClear.x - draggedWhileLit.x)).toBeLessThan(3);
  expect(Math.abs(afterSecondClear.y - draggedWhileLit.y)).toBeLessThan(3);
});

test("folding a branch keeps the zoom and only fades in new boxes", async ({ page }) => {
  await page.goto(FEATURE);
  await expect(node(page, "output:fields")).toBeVisible();
  const viewport = () => page.locator(".react-flow__viewport").getAttribute("style");
  const before = await viewport();
  await node(page, "api").locator(".cnt").click();
  await expect(node(page, "output:fields")).toHaveCount(0);
  expect(await viewport()).toBe(before);
  await node(page, "api").locator(".cnt").click();
  await expect(node(page, "output:fields")).toBeVisible();
  // The endpoint with its request, response, errors and side effects.
  await expect(page.locator(".react-flow__node.enter")).toHaveCount(5);
});

test("a feature page boxes its steps by group", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  await expect(page.locator('.react-flow__node-lane[data-id^="group:steps-"] .lh')).toHaveText(["1. Input validation", "Get Additional Data", "2. Persistence and Response"]);
  await expect(node(page, "process:check-duplicate")).toBeVisible();
  const box = async (l: ReturnType<typeof node>) => (await l.boundingBox())!;
  const first = await box(page.locator('.react-flow__node-lane[data-id^="group:steps-"]').first());
  const step = await box(node(page, "process:check-duplicate"));
  expect(step.y + step.height).toBeLessThan(first.y + first.height);
  await node(page, "group:process").locator(".cnt").click();
  await expect(page.locator('.react-flow__node-lane[data-id^="group:steps-"], .react-flow__node-lane[data-id^="group:calls-"]')).toHaveCount(0);
});

test("a group description never runs into the first step", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/filter");
  await expect(node(page, "process:validate-filters")).toBeVisible();
  const lanes = page.locator(".react-flow__node-lane");
  await expect(lanes).toHaveCount(3);
  for (const [i, first] of ["validate-filters", "query-students", "page-results"].entries()) {
    const note = (await lanes.nth(i).locator(".ln").boundingBox())!;
    const step = (await node(page, `process:${first}`).boundingBox())!;
    expect(note.y + note.height).toBeLessThan(step.y);
  }
});

test("boxed steps are evenly spaced, and the line reaches its box", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/filter");
  await expect(node(page, "process:respond")).toBeVisible();
  // Distances in diagram pixels, so the zoom does not matter.
  const gaps = await page.evaluate(() => {
    const flow = document.querySelector<HTMLElement>(".react-flow__viewport")!;
    const zoom = new DOMMatrix(getComputedStyle(flow).transform).a;
    const rect = (id: string) => document.querySelector(`.react-flow__node[data-id="${id}"]`)!.getBoundingClientRect();
    const box = rect("group:steps-return-result");
    const [first, last] = [rect("process:page-results"), rect("process:respond")];
    const line = document.querySelector<SVGPathElement>('.react-flow__edge[data-id="group:process->group:steps-return-result"] path.react-flow__edge-path')!;
    const end = line.getPointAtLength(line.getTotalLength()).matrixTransform(line.getScreenCTM()!);
    return {
      between: (last.top - first.bottom) / zoom,
      below: (box.bottom - last.bottom) / zoom,
      side: (first.left - box.left) / zoom,
      line: (box.left - end.x) / zoom,
      // Under the description, above a first step that calls nothing.
      under: [["input-prep-and-validation", "validate-filters"], ["return-result", "page-results"]].map(([group, step]) => {
        const note = document.querySelector(`.react-flow__node[data-id="group:steps-${group}"] .ln`)!.getBoundingClientRect();
        return (rect(`process:${step}`).top - note.bottom) / zoom;
      }),
    };
  });
  expect(gaps.between).toBeGreaterThanOrEqual(16);
  expect(Math.abs(gaps.below - gaps.side)).toBeLessThan(3);
  expect(Math.abs(gaps.line)).toBeLessThan(1.5);
  for (const under of gaps.under) expect(under).toBeGreaterThanOrEqual(12);
  expect(Math.abs(gaps.under[0] - gaps.under[1])).toBeLessThan(4);
});

test("clicking a group box highlights it with its steps", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  await expect(node(page, "process:resolve-school")).toBeVisible();
  const box = page.locator('.react-flow__node[data-id="group:steps-get-additional-data"]');
  await box.locator(".lh").click();
  await expect(page).toHaveURL(/#group:steps-get-additional-data$/);
  await expect(box.locator(".lane")).toHaveClass(/sel/);
  await expect(node(page, "process:resolve-school")).not.toHaveClass(/dim/);
  await expect(node(page, "process:validate-input")).toHaveClass(/dim/);
  // Add school details calls this box, so it stays lit; the step before it does not.
  await expect(node(page, "process:add-school-details")).not.toHaveClass(/dim/);
  await expect(page.locator(".dock").getByTestId("ladder")).toContainText("3.1 Resolve school");
});

test("draws links and calls one column right, with conditions, ends and where each node comes from", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  await expect(node(page, "process:reject-duplicate")).toBeVisible();
  // The call to Get Additional Data, and Check duplicate's 1 row arm. Its else goes to the item below it in
  // the same column, which the order already shows, so it has no line.
  await expect(page.locator(".react-flow__edge path.flowl")).toHaveCount(2);
  await expect(page.locator(".fel.flowl", { hasText: "1 row" })).toBeVisible();
  await expect(page.locator(".fel.flowl", { hasText: /^else$/ })).toHaveCount(0);
  await expect(node(page, "process:reject-duplicate").locator(".ends")).toHaveText("ends");
  // Add school details calls Get Additional Data, which moves it one column right and below. Persistence and
  // Response has no written link in, so it stays in the first column, under Input validation.
  const lane = async (id: string) => (await page.locator(`.react-flow__node[data-id="group:steps-${id}"]`).boundingBox())!;
  const [a, b, c] = [await lane("input-validation"), await lane("get-additional-data"), await lane("persistence-and-response")];
  expect(b.x).toBeGreaterThan(a.x + a.width);
  expect(b.y).toBeGreaterThan(a.y + a.height);
  expect(Math.abs(c.x - a.x)).toBeLessThan(2);
  expect(c.y).toBeGreaterThan(a.y + a.height);
  await page.locator('.react-flow__node[data-id="group:steps-get-additional-data"] .lh').click();
  const dock = page.locator(".dock");
  // How it works is a ladder: in from the caller, each step, out back to it. Names link to their boxes.
  const how = dock.getByTestId("how");
  await expect(how.getByTestId("ladder")).toContainText("ValidRequest from 3. Add school details");
  await expect(how.getByTestId("ladder")).toContainText("3.2 Build record");
  await expect(how.getByTestId("ladder")).toContainText("StudentRecord back to 3. Add school details");
  // The table view is a preference, kept across reloads.
  await how.getByRole("button", { name: "Table" }).click();
  await expect(how.getByTestId("flow-table")).toBeVisible();
  await page.reload();
  await page.locator('.react-flow__node[data-id="group:steps-get-additional-data"] .lh').click();
  await expect(page.locator(".dock").getByTestId("flow-table")).toBeVisible();
  await page.locator(".dock").getByRole("button", { name: "Ladder" }).click();
  // A step's branch is a Next table; its target opens that box.
  await page.goto("/platform/student/service/student/feature/register#process:check-duplicate");
  const next = page.locator(".dock").getByTestId("next");
  await expect(next).toContainText("1 row7. Reject duplicate");
  await next.getByRole("link", { name: "7. Reject duplicate" }).click();
  await expect(page).toHaveURL(/#process:reject-duplicate$/);
  await expect(page.getByRole("button", { name: /No problems/ })).toBeVisible();
});

test("a final group shows FINAL, can be swapped for its function, and offers the step to paste", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  const box = page.locator('.react-flow__node[data-id="group:steps-get-additional-data"]');
  await expect(box.locator(".fin")).toHaveText("final");
  await expect(box.locator(".swp")).toHaveText("⇄ fn");
  await expect(page.locator('.react-flow__node[data-id="group:steps-input-validation"] .fin')).toHaveCount(0);
  await box.locator(".lh").click();
  const cmd = page.locator(".dock [data-testid=command]");
  await expect(cmd).toContainText("Replace with a call");
  await expect(cmd.locator("pre")).toContainText("- to: fn/get-additional-data");
  await expect(cmd.getByRole("button", { name: "Copy" })).toBeVisible();
  await expect(page.locator(".dock")).toContainText("same steps, in and out");
  await page.locator(".dock a", { hasText: "Open fn get-additional-data" }).click();
  await expect(page).toHaveURL(/\/function\/get-additional-data/);
  // A function with a process is drawn like a feature: its steps, and the cards they use.
  // (The feature page can linger a moment during the client navigation, so match the function's own numbering.)
  await expect(node(page, "process:resolve-school").filter({ hasText: "1. Resolve school" })).toBeVisible();
  await expect(node(page, "process:build-record").filter({ hasText: "2. Build record" })).toBeVisible();
  await expect(node(page, "process:resolve-school").filter({ hasText: "3. Resolve school" })).toHaveCount(0);
  await expect(node(page, "uses:student/student/fn/build-student-record")).toBeVisible();
  await expect(page.getByRole("button", { name: /No problems/ })).toBeVisible();
});

test("a kind box can be highlighted, with what it holds and what uses it", async ({ page }) => {
  await page.goto("/platform/notify");
  const lanes = (id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
  const box = lanes("group:data-queue");
  await box.locator(".lh").click();
  await expect(page).toHaveURL(/#group:data-queue$/);
  await expect(box.locator(".lane")).toHaveClass(/sel/);
  await expect(lanes("group:data-database").locator(".lane")).toHaveClass(/dim/);
});

test("a lane can be highlighted by its title", async ({ page }) => {
  await page.goto("/platform/notify");
  const lanes = (id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
  const lane = lanes("group:internal");
  await lane.locator(".lh").click();
  await expect(page).toHaveURL(/#group:internal$/);
  await expect(lane.locator(".lane")).toHaveClass(/sel/);
});

test("dependency cards have room between them", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  await expect(node(page, "dep:school/res/student-db").or(node(page, "dep:student/res/student-db"))).toBeVisible();
  // Gaps in diagram pixels between the cards under Dependencies, top to bottom.
  const gaps = await page.evaluate(() => {
    const zoom = new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")!).transform).a;
    const cards = [...document.querySelectorAll('.react-flow__node[data-id^="dep:"], .react-flow__node[data-id^="fn:"]')].map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    return cards.slice(1).map((c, i) => (c.top - cards[i].bottom) / zoom);
  });
  // Six from before, plus the service library, service resource and platform library the steps now call.
  expect(gaps).toHaveLength(9);
  for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(16);
});

test("a branch folds only from its button; its body highlights what it connects", async ({ page }) => {
  await page.goto(FEATURE);
  await expect(node(page, "output:fields")).toBeVisible();
  await node(page, "api").locator(".bt").click();
  await expect(page).toHaveURL(/#api$/);
  await expect(node(page, "output:fields")).toBeVisible();
  await expect(node(page, "output:fields")).not.toHaveClass(/dim/);
  await expect(node(page, "input:fields")).not.toHaveClass(/dim/);
  await expect(node(page, "dep:school/res/roster-db")).toHaveClass(/dim/);
  await node(page, "group:process").locator(".bt").click();
  await expect(node(page, "process:validate-input")).not.toHaveClass(/dim/);
  await expect(node(page, "output:fields")).toHaveClass(/dim/);
  // The button folds without moving the selection.
  await node(page, "api").locator(".cnt").click();
  await expect(node(page, "output:fields")).toHaveCount(0);
  await expect(page).toHaveURL(/#group:process$/);
});

test("essential functions get their special node", async ({ page }) => {
  await page.goto(FEATURE);
  const fn = node(page, "fn:lib/shared/validate-uuid");
  await expect(fn).toHaveClass(/essential/);
  await expect(fn).toContainText("Essential");
  await expect(node(page, "uses:lib/shared/validate-uuid").locator(".star")).toBeVisible();
});

test("an unknown address shows suggestions", async ({ page }) => {
  // The page shell streams before the lookup fails, so the status can be 200; the content is the not-found page.
  await page.goto("/platform/schol");
  await expect(page.getByRole("heading", { name: "Nothing at this address" })).toBeVisible();
  await expect(page.getByRole("link", { name: "School Directory Platform" }).last()).toBeVisible();
});

test("highlighted line labels draw above every line", async ({ page }) => {
  await page.goto("/platform/school");
  await node(page, "service:school/schools").click();
  await expect(page.locator(".fel.lit").first()).toBeVisible();
  const zIndexes = (selector: string) => page.locator(selector).evaluateAll((els) => els.map((e) => Number(getComputedStyle(e).zIndex) || 0));
  const lines = await zIndexes(".react-flow__edges > svg");
  const labels = await zIndexes(".fel.lit");
  expect(Math.min(...labels)).toBeGreaterThan(Math.max(...lines));
});

test("lines draw behind cards unless highlighted", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  await expect(node(page, "uses:student/res/school-cache")).toBeVisible();
  const z = (selector: string) => page.locator(selector).evaluateAll((els) => els.map((e) => Number(getComputedStyle(e).zIndex) || 0));
  const cardZ = Math.min(...(await z(".react-flow__node-box")));
  expect(Math.max(...(await z(".react-flow__edges > svg")))).toBeLessThan(cardZ);
  await node(page, "uses:school").click();
  await expect(page.locator(".fe.lit").first()).toBeVisible();
  const litEdgeZ = await page.locator(".react-flow__edge:has(.fe.lit)").first().evaluate((e) => Number(getComputedStyle(e.closest("svg")!).zIndex) || 0);
  expect(litEdgeZ).toBeGreaterThan(cardZ);
});

test("the home page hides line labels until they are asked for, and remembers the choice", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".react-flow__edge-path")).toHaveCount(HOME_LINES);
  await expect(labelToggle(page)).not.toBeChecked();
  await expect(page.locator(".fel")).toHaveCount(0);
  await labelToggle(page).check();
  await expect(page.locator(".fel")).toHaveCount(HOME_LINES);
  await page.reload();
  await expect(labelToggle(page)).toBeChecked();
  await expect(page.locator(".fel")).toHaveCount(HOME_LINES);
  await labelToggle(page).uncheck();
  await expect(page.locator(".fel")).toHaveCount(0);
  await page.goto("/platform/student");
  await expect(labelToggle(page)).toHaveCount(0);
});

test("the home page names every connection, with no label covering a box or another label", async ({ page }) => {
  await page.goto("/");
  await labelToggle(page).check();
  await expect(page.locator(".fel")).toHaveCount(HOME_LINES);
  const covered = await page.evaluate(() => {
    const rects = (selector: string) => [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
    const labels = rects(".fel");
    const boxes = rects(".bx");
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return labels.filter((a, i) => boxes.some((b) => hit(a, b)) || labels.slice(i + 1).some((b) => hit(a, b))).length;
  });
  expect(covered).toBe(0);
  const view = (await page.locator(".react-flow").boundingBox())!;
  for (const label of await page.locator(".fel").all()) {
    const at = (await label.boundingBox())!;
    expect(at.x, "label cut off on the left").toBeGreaterThanOrEqual(view.x);
    expect(at.y + at.height, "label cut off below").toBeLessThanOrEqual(view.y + view.height);
  }
});

test("home-page labels keep clear of boxes for a selected box, and after a drag", async ({ page }) => {
  await page.goto("/");
  const covered = () =>
    page.evaluate(() => {
      const rects = (selector: string) => [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
      const [labels, boxes] = [rects(".fel"), rects(".bx")];
      const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return labels.filter((a, i) => boxes.some((b) => hit(a, b)) || labels.slice(i + 1).some((b) => hit(a, b))).length;
    });
  await node(page, "platform:student").click();
  await expect(page.locator(".fel.lit").first()).toBeVisible();
  expect(await page.locator(".fel").count()).toBeLessThan(HOME_LINES);
  expect(await covered()).toBe(0);
  const at = (await node(page, "platform:student").boundingBox())!;
  await page.mouse.move(at.x + 40, at.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x + 70, at.y + 28, { steps: 6 });
  await page.mouse.up();
  await expect.poll(covered).toBe(0);
  await labelToggle(page).check();
  await expect(page.locator(".fel")).toHaveCount(HOME_LINES);
  expect(await covered()).toBe(0);
});

// AGENTS.md: home-page lines are animated bezier curves (C), also after a drag.
test("every line on the home page is a bezier curve and stays one when dragging a box", async ({ page }) => {
  await page.goto("/");
  await labelToggle(page).check();
  await expect(page.locator(".fel")).toHaveCount(HOME_LINES);
  const paths = () => page.locator(".react-flow__edge-path").evaluateAll((els) => els.map((p) => p.getAttribute("d")!));
  const before = await paths();
  expect(before).toHaveLength(HOME_LINES);
  for (const d of before) expect(d).toContain("C");
  const at = (await node(page, "platform:school").boundingBox())!;
  await page.mouse.move(at.x + 40, at.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x + 200, at.y + 60, { steps: 8 });
  await page.mouse.up();
  const after = await paths();
  expect(after).not.toEqual(before);
  for (const d of after) expect(d).toContain("C");
});

test("a busy box's highlighted lines curve out of one point and their labels stay readable", async ({ page }) => {
  await page.goto("/platform/student");
  await node(page, "service:student/student").click();
  await expect(page.locator(".fel.lit").first()).toBeVisible();
  const covered = await page.evaluate(() => {
    const rects = (selector: string) => [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
    const labels = rects(".fel.lit");
    const boxes = rects(".bx");
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return labels.filter((a, i) => boxes.some((b) => hit(a, b)) || labels.slice(i + 1).some((b) => hit(a, b))).length;
  });
  expect(covered).toBe(0);
  const starts = await page.locator(".react-flow__edge-path.lit").evaluateAll((paths) =>
    paths.map((p) => {
      const { x, y } = (p as SVGPathElement).getPointAtLength(0);
      return `${Math.round(x)},${Math.round(y)}`;
    }),
  );
  expect(starts.length).toBeGreaterThan(5);
  // Lines come in from the client and from the Fees Platform's Payments Service; every other one leaves from the same point.
  expect(new Set(starts).size).toBe(3);
  for (const d of await page.locator(".react-flow__edge-path.lit").evaluateAll((paths) => paths.map((p) => p.getAttribute("d")!))) expect(d).toContain("C");
});

test("no box on a platform page cuts off its own text", async ({ page }) => {
  await page.goto("/platform/student");
  await expect(page.locator(".bx").first()).toBeVisible();
  const clipped = await page.locator(".bx .bs").evaluateAll((els) => els.filter((e) => e.clientHeight < parseFloat(getComputedStyle(e).fontSize)).length);
  expect(clipped).toBe(0);
});

test("a service page leaves room for every line label between its boxes", async ({ page }) => {
  await page.goto("/platform/school/service/schools");
  await expect(page.locator(".fel")).toHaveCount(5);
  const covered = await page.evaluate(() => {
    const rects = (selector: string) => [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
    const labels = rects(".fel");
    const boxes = rects(".bx");
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return labels.filter((a, i) => boxes.some((b) => hit(a, b)) || labels.slice(i + 1).some((b) => hit(a, b))).length;
  });
  expect(covered).toBe(0);
});

test.describe("a feature starts from any protocol", () => {
  for (const [url, label, badge, inputs] of [
    ["/platform/school/service/roster/feature/enroll", "POST /schools/{schoolId}/students", "HTTP", "Request fields"],
    ["/platform/school/service/schools/feature/get-school-grpc", "rpc SchoolLookup.GetSchool", "gRPC", "GetSchoolRequest fields"],
    ["/platform/school/service/roster/feature/sync-student", "consume roster-inbox", "SQS", "Message payload"],
    ["/platform/student/service/reporting/feature/rollup", "consume student.registered", "Kafka", "Message payload"],
    ["/platform/student/service/reporting/feature/nightly-summary", "cron 0 2 * * *", "Schedule", "No input"],
  ]) {
    test(`${badge}: ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${url}#api:endpoint`);
      await expect(node(page, "api")).toContainText("Entry");
      await expect(node(page, "api:endpoint")).toContainText(label);
      await expect(node(page, "api:endpoint")).toContainText(badge);
      if (inputs === "No input") await expect(node(page, "input:fields")).toHaveCount(0);
      else await expect(node(page, "input:fields")).toContainText(inputs);
      await expect(page.locator(".dock")).toContainText(`Entry · ${badge}`);
      expect(errors).toEqual([]);
    });
  }
});

test("queues and topics show the broker they run on", async ({ page }) => {
  await page.goto("/platform/student");
  await expect(node(page, "dep:student/res/student-events")).toContainText("Kafka");
  await expect(node(page, "dep:student/res/notifications-topic")).toContainText("SNS");
  await page.goto("/platform/school");
  await expect(node(page, "dep:school/res/roster-inbox")).toContainText("SQS");
});

test.describe("a one-way entry shows its Outcome and Side effects instead of a response", () => {
  for (const [url, outcome, emit] of [
    ["/platform/school/service/roster/feature/sync-student", "roster-dlq", "updates Roster DB"],
    ["/platform/student/service/reporting/feature/rollup", "Idempotency", "updates Reporting DB"],
    ["/platform/student/service/reporting/feature/nightly-summary", "skip this run", "creates in Reporting DB"],
    ["/platform/school/service/schools/feature/school-updated", "202 Accepted", "updates School DB"],
  ]) {
    test(url.split("/").pop()!, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${url}#api:outcome`);
      await expect(selected(page)).toHaveAttribute("data-node-id", "api:outcome");
      await expect(node(page, "api:outcome")).toContainText(outcome);
      await expect(node(page, "api:emits")).toContainText(emit);
      await expect(node(page, "output:fields")).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  test("a feature that replies shows its Response and its Side effects", async ({ page }) => {
    await page.goto("/platform/student/service/student/feature/register#api:emits");
    await expect(selected(page)).toHaveAttribute("data-node-id", "api:emits");
    await expect(node(page, "output:fields")).toBeVisible();
    await expect(node(page, "api:outcome")).toHaveCount(0);
    await expect(node(page, "api:emits")).toContainText("publishes");
  });

  test("an inbound webhook names its sender", async ({ page }) => {
    await page.goto("/platform/school/service/schools/feature/school-updated#api:endpoint");
    await expect(node(page, "api:endpoint")).toContainText("Webhook");
    await expect(node(page, "api:endpoint")).toContainText("State school registry");
    await expect(page.locator(".dock")).toContainText("Entry · Webhook");
  });
});

test.describe("the Fees and Notifications samples", () => {
  test("the home page shows all five platforms", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/");
    for (const p of ["fees", "identity", "notify", "school", "student"]) await expect(node(page, `platform:${p}`)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("a platform page names what it uses and what uses it", async ({ page }) => {
    await page.goto("/platform/fees");
    await expect(page.locator(".dock")).toContainText("Student Service (Student Platform)");
    await expect(page.locator(".dock")).toContainText("Dispatcher (Notifications Platform)");
  });

  test("a step's calls fit the details box, each headed by its URL or method", async ({ page }) => {
    await page.goto("/platform/fees/service/payments/feature/payment-confirmed#process:post-ledger");
    const table = page.locator(".dc table.wrap");
    await expect(table.locator("tr.lead")).toHaveText(["Call rpc Ledger.PostEntry"]);
    await expect(table.locator("tr.heads th")).toHaveText(["Sends", "Receives"]);
    expect(await table.evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth), "nothing is cut off").toBe(true);
  });

  for (const [url, badge] of [
    ["/platform/fees/service/ledger/feature/list-balances", "gRPC"],
    ["/platform/fees/service/payments/feature/payment-confirmed", "Webhook"],
    ["/platform/notify/service/dispatcher/feature/payment-receipt", "Kafka"],
    ["/platform/notify/service/email/feature/send-email", "SQS"],
    ["/platform/fees/service/reconciliation/feature/nightly-reconcile", "Schedule"],
  ]) {
    test(`${badge}: ${url.split("/").pop()}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${url}#api:endpoint`);
      await expect(node(page, "api:endpoint")).toContainText(badge);
      expect(errors).toEqual([]);
    });
  }

  test("an outbound webhook shows as an event a step publishes", async ({ page }) => {
    await page.goto("/platform/notify/service/sms/feature/delivery-receipt#api:emits");
    await expect(node(page, "api:emits")).toContainText("publishes POST to subscribers");
  });
});

test("an HTTP endpoint opens its operation in the API reference", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/platform/student/service/student/feature/register#api:endpoint");
  await page.getByRole("link", { name: "Open API reference" }).click();
  await expect(page).toHaveURL(/\/service\/student\/feature\/register\/api#\/default\/registerStudent$/);
  await expect(page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("link")).toHaveText(["Platforms", "Student Platform", "Student Service", "Register student", "API reference"]);
  const operation = page.locator("#operations-default-registerStudent.is-open");
  await expect(operation.locator(".opblock-body")).toContainText("Request body");
  expect(errors).toEqual([]);
});

test.describe("libraries and resources at each level", () => {
  test("a platform page shows its own libraries and nothing a single service owns", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/platform/student");
    await expect(node(page, "library:student/lib/student-shared")).toBeVisible();
    await expect(page.locator(".react-flow__node-lane .lh", { hasText: "Platform libraries" })).toBeVisible();
    for (const hidden of ["library:student/student/lib/student-rules", "dep:student/student/res/registration-locks", "fn:student/student/fn/build-student-record"])
      await expect(node(page, hidden)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("a service page shows the libraries, resources and functions only it may use", async ({ page }) => {
    await page.goto("/platform/student/service/student");
    for (const shown of ["library:student/student/lib/student-rules", "fn:student/student/lib/student-rules/check-age", "dep:student/student/res/registration-locks", "fn:student/student/fn/build-student-record"])
      await expect(node(page, shown)).toBeVisible();
  });

  test("library function pages at each level load with breadcrumbs that follow the folders", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/platform/student/service/student/library/student-rules/function/check-age");
    // As above: the loading view's header can still be there next to the real one.
    await expect(page.locator(".loading")).toHaveCount(0);
    await expect(page.locator(".top")).toContainText("Student rules");
    await expect(page.locator(".top")).toContainText("Student Service");
    await page.goto("/platform/student/library/student-shared/function/school-day");
    await expect(page.locator(".loading")).toHaveCount(0);
    await expect(page.locator(".top")).toContainText("Student shared");
    expect(errors).toEqual([]);
  });

  test("the functions catalogue lists only global libraries", async ({ page }) => {
    await page.goto("/functions");
    const catalogue = page.locator("main .grid");
    await expect(catalogue.getByText("normalizeEmail").first()).toBeVisible();
    for (const hidden of ["checkAge", "schoolDay", "buildStudentRecord"]) await expect(catalogue.getByText(hidden, { exact: true })).toHaveCount(0);
  });
});

test("functions are boxed by level, and the level chip sits on the box", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  const chip = (id: string) => page.locator(`.react-flow__node[data-id="${id}"] .lhr .reach`);
  // Step calls: functions sit in level boxes, lines still end on the function card.
  await expect(chip("group:calls-service")).toHaveText("Service");
  await expect(chip("group:calls-platform")).toHaveText("Platform");
  await expect(node(page, "uses:student/student/lib/student-rules/check-age").locator(".reach")).toHaveCount(0);
  await expect(page.locator('.react-flow__edge[data-id*="check-age"]').first()).toBeAttached();
  // Dependencies branch is boxed the same way.
  await expect(chip("group:deps-service")).toHaveText("Service");
  await expect(chip("group:deps-platform")).toHaveText("Platform");
  // Resources keep their own chip; shared platform resources have none.
  await expect(node(page, "uses:student/student/res/registration-locks").locator(".reach")).toHaveText("Service");
  await expect(node(page, "uses:student/res/student-db").locator(".reach")).toHaveCount(0);

  await page.goto("/platform/student/service/student");
  await expect(chip("group:fn-global")).toHaveText("Global");
  await expect(chip("group:fn-platform")).toHaveText("Platform");
  await expect(chip("group:fn-service")).toHaveText("Service");
});

test("step calls sit in three columns: own code, data stores, then everything beyond", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  const x = async (id: string) => (await node(page, id).boundingBox())!.x;
  await expect(node(page, "uses:school")).toBeVisible();
  const own = await x("uses:student/student/lib/student-rules/check-age");
  const store = await x("uses:student/res/student-db");
  const beyond = await x("uses:school");
  expect(own).toBeLessThan(store);
  expect(store).toBeLessThan(beyond);
});

test("a dependency used by two steps is one card, and lighting it shows what each step does", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  await expect(page.locator('[data-node-id="uses:student/res/student-db"]')).toHaveCount(1);
  // An old link to one call opens the dependency's card.
  await page.goto("/platform/student/service/student/feature/register#call:save-student:student-db");
  await expect(selected(page)).toHaveAttribute("data-node-id", "uses:student/res/student-db");
  await expect(node(page, "process:check-duplicate")).toHaveClass(/near/);
  await expect(node(page, "process:save-student")).toHaveClass(/near/);
  await expect(page.locator(".fel.lit", { hasText: /^create$/ })).toBeVisible();
  await expect(page.locator(".fel.lit", { hasText: /^read$/ })).toBeVisible();
  // The card is as wide as the column the layout keeps for it.
  expect((await node(page, "uses:student/res/student-db").boundingBox())!.width).toBeGreaterThan((await node(page, "process:save-student").boundingBox())!.width);
});

test("a feature with several lines lists them, and each line has its own page", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/register");
  const versions = page.locator("section").filter({ has: page.getByRole("heading", { name: "Versions (2)" }) });
  await expect(versions.locator(".xm strong")).toHaveText(["v1", "v2 (this page)"]);
  await expect(versions.locator(".xm .mono").first()).toHaveText("1.1.3 · deprecated until 2027-06-30");
  // The other lines are not "other features".
  const others = page.locator("section").filter({ has: page.getByRole("heading", { name: "Other features" }) });
  await expect(others.getByText("Register student", { exact: false })).toHaveCount(0);
  await versions.locator(".xm").first().click();
  await expect(page).toHaveURL(/feature\/register(@|%40)v1$/);
  await expect(versions.locator(".xm strong")).toHaveText(["v1 (this page)", "v2"]);
  await expect(page.getByText("Register student v1").first()).toBeVisible();
});

test("the service page lists each feature once, for the line its service loads", async ({ page }) => {
  await page.goto("/platform/student/service/student");
  const features = page.locator("section").filter({ has: page.getByRole("heading", { name: "Features (3)" }) });
  await expect(features.locator(".xm strong", { hasText: /^Register student/ })).toHaveText(["Register student"]);
  await expect(features.locator(".xm", { hasText: "Register student" }).locator(".mono")).toHaveText("HTTP · POST /students · v2 · 2 versions");
});

test("a step shows its source code, and a file name finds the step", async ({ page }) => {
  await page.goto("/platform/student/service/student/feature/find#process:query-students");
  const code = page.locator(".dock").getByTestId("source-code");
  await expect(code.getByRole("heading")).toHaveText("Source code");
  await expect(code.getByRole("link")).toHaveText("services/student/src/find/repository.ts#StudentRepository.search");
  await expect(code.getByRole("link")).toHaveAttribute("href", /^https:\/\/github\.com\/example-org\/student-platform\/blob\/HEAD\/services\/student\/src\/find\/repository\.ts$/);
  await page.goto("/");
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.locator(".palette input")).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.locator(".palette input").fill("repository.ts");
  await expect(page.locator("#search-results li")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/feature\/find#process:query-students$/);
});

test("the platform filter opens picked platforms up to their services, and the URL keeps the choice", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await expect(node(page, "platform:fees")).toBeVisible();
  // Marks the diagram, and counts moments when it is not on the page: a filter swaps the page in place, so neither happens.
  await page.evaluate(() => {
    document.querySelector(".react-flow")!.setAttribute("data-kept", "1");
    (window as unknown as { blank: number }).blank = 0;
    new MutationObserver(() => !document.querySelector(".react-flow") && ((window as unknown as { blank: number }).blank += 1)).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole("button", { name: /Show: All platforms/ }).click();
  await page.getByRole("checkbox", { name: "Fees Platform" }).click();
  await expect(page).toHaveURL(/\/\?platforms=fees$/);
  await expect(node(page, "service:fees/payments")).toBeVisible();
  expect(await page.evaluate(() => [document.querySelector(".react-flow")?.getAttribute("data-kept"), (window as unknown as { blank: number }).blank])).toEqual(["1", 0]);
  await expect(node(page, "service:student/student")).toHaveClass(/faint/);
  await expect(node(page, "service:school/schools")).toHaveCount(0);
  // The list stays open, with the keyboard where it was.
  await expect(page.getByRole("checkbox", { name: "Fees Platform" })).toBeFocused();
  await page.getByRole("checkbox", { name: "Hide connected platforms" }).click();
  await expect(page).toHaveURL(/platforms=fees&only=1$/);
  await expect(node(page, "service:student/student")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".pfm")).toHaveCount(0);

  await page.reload();
  await expect(node(page, "service:fees/payments")).toBeVisible();
  await node(page, "service:fees/payments").click();
  await expect(page).toHaveURL(/only=1#service:fees\/payments$/);
  await page.goBack();
  await expect(node(page, "service:student/student")).toBeVisible();
  await page.getByRole("button", { name: /Show: Fees Platform/ }).click();
  await page.getByRole("button", { name: "Show all platforms" }).click();
  await expect(node(page, "platform:fees")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  expect(errors).toEqual([]);
});

test("the diagram lock stops boxes moving by accident, and unlocking brings dragging back", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  const box = node(page, "platform:fees");
  await expect(box).toBeVisible();
  const drag = async (dx: number, dy: number) => {
    const at = (await settled(box))!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width / 2 + dx, at.y + at.height / 2 + dy, { steps: 12 });
    await page.mouse.up();
    return (await settled(box))!;
  };

  await page.getByRole("button", { name: /^Lock the diagram/ }).click();
  await expect(page.getByRole("button", { name: /^Unlock the diagram/ })).toHaveAttribute("aria-pressed", "true");
  const before = await settled(box);
  const locked = await drag(160, 120);
  expect(Math.abs(locked!.x - before!.x) + Math.abs(locked!.y - before!.y)).toBeLessThan(2);

  await page.getByRole("button", { name: /^Unlock the diagram/ }).click();
  await expect(page.getByRole("button", { name: /^Lock the diagram/ })).toHaveAttribute("aria-pressed", "false");
  const moved = await drag(160, 120);
  expect(Math.abs(moved.x - locked!.x) + Math.abs(moved.y - locked!.y)).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});

test("a call to another platform shows the platform, which opens to its services and their features", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/platform/fees/service/payments/feature/create-payment");
  await expect(node(page, "uses:student")).toBeVisible();
  await expect(node(page, "uses:student/student")).toHaveCount(0);
  await node(page, "uses:student").locator(".cnt").click();
  await expect(node(page, "uses:student/student")).toBeVisible();
  await node(page, "uses:student/student").click();
  await expect(page).toHaveURL(/#uses:student\/student$/);
  // Folding it away selects the platform.
  await node(page, "uses:student").locator(".cnt").click();
  await expect(node(page, "uses:student/student")).toHaveCount(0);
  await expect(selected(page)).toHaveAttribute("data-node-id", "uses:student");

  // Dependencies has the same chain, folded on its own.
  await node(page, "dep:student").locator(".cnt").click();
  await expect(node(page, "dep:student/student")).toBeVisible();
  await expect(node(page, "uses:student/student")).toHaveCount(0);

  // Inside the platform the service comes first, and a link to a feature behind it opens the way.
  await page.goto("/platform/fees/service/payments/feature/payment-confirmed");
  await expect(node(page, "uses:fees/ledger")).toBeVisible();
  await expect(node(page, "uses:fees/ledger/post-entry")).toHaveCount(0);
  await page.goto("/platform/fees/service/payments/feature/payment-confirmed#uses:fees/ledger/post-entry");
  await expect(selected(page)).toHaveAttribute("data-node-id", "uses:fees/ledger/post-entry");
  expect(errors).toEqual([]);
});

test("a service page opens a platform to the service and features it calls, and keeps it open", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/platform/fees/service/payments");
  await expect(node(page, "platform:student")).toBeVisible();
  await expect(node(page, "dep:student/student")).toHaveCount(0);
  await node(page, "platform:student").locator(".cnt").click();
  await expect(node(page, "dep:student/student")).toBeVisible();
  await node(page, "dep:fees/ledger").locator(".cnt").click();
  await expect(node(page, "dep:fees/ledger/post-entry")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("platform-registry-layout:fees/payments"))).toContain("dep:fees/ledger");
  await page.reload();
  await expect(node(page, "dep:student/student")).toBeVisible();
  await expect(node(page, "dep:fees/ledger/post-entry")).toBeVisible();
  await page.evaluate(() => localStorage.clear());
  // A link to a card behind a folded one opens the way to it.
  await page.goto("/platform/student/service/student#dep:school/schools");
  await expect(selected(page)).toHaveAttribute("data-node-id", "dep:school/schools");
  expect(errors).toEqual([]);
});

test("the theme follows the system until one is chosen, and the choice survives a reload", async ({ page }) => {
  const errors = watchErrors(page);
  const canvas = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(FEATURE);
  expect(await canvas()).toBe("rgb(15, 15, 15)");
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  expect(await canvas()).toBe("rgb(255, 255, 255)");
  await page.reload();
  await expect(page.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
  expect(await canvas()).toBe("rgb(255, 255, 255)");
  expect(errors).toEqual([]);
});

for (const [scheme, green] of [["light", "rgb(21, 128, 61)"], ["dark", "rgb(34, 197, 94)"]] as const)
  test(`breadcrumbs turn green on hover, text only, and glow faintly while pressed (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(FEATURE);
    for (const link of await page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("link").all()) {
      await link.hover();
      await expect(link).toHaveCSS("color", green);
      await expect(link).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    await page.mouse.down();
    const pressed = page.locator(".crumbs a[aria-current]");
    await expect(pressed).toHaveCSS("color", green);
    await expect(pressed).toHaveCSS("text-shadow", /0\.6\) 0px 0px 8px/);
    await expect(pressed).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(pressed).toHaveCSS("box-shadow", "none");
    await page.mouse.up();
  });

test("the breadcrumb line slides to the link pointed at or focused, and back to the current page", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(FEATURE);
  const links = page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("link");
  /** The line is under this link's text: 8px in from each side of the link. */
  const under = async (link: ReturnType<Page["locator"]>) =>
    expect(async () => {
      const [line, box] = [(await page.locator(".cline:visible").boundingBox())!, (await link.boundingBox())!];
      expect(Math.abs(line.x - box.x - 8)).toBeLessThan(1);
      expect(Math.abs(line.width - box.width + 16)).toBeLessThan(1.5);
      expect(line.y).toBeGreaterThan(box.y + box.height / 2);
      expect(line.y).toBeLessThan(box.y + box.height);
    }).toPass({ timeout: 3000 });
  await under(links.last());
  await links.nth(1).hover();
  await under(links.nth(1));
  await links.first().hover();
  await under(links.first());
  await page.mouse.move(600, 500);
  await under(links.last());

  await page.keyboard.press("Tab");
  await expect(links.first()).toBeFocused();
  await under(links.first());
  await links.first().blur();
  await under(links.last());

  // Following a link: the page it leads to is now the current one, and keeps the line.
  await links.nth(1).click();
  await expect(page).toHaveURL(/\/platform\/school$/);
  await expect(links).toHaveCount(2);
  await page.mouse.move(600, 500);
  await under(links.last());
  await page.goBack();
  await expect(links).toHaveCount(4);
  await under(links.last());
  expect(errors).toEqual([]);
});

test("a platform page opens another platform to the services it calls, and keeps it open", async ({ page }) => {
  await page.goto("/platform/student");
  await expect(node(page, "platform:school")).toBeVisible();
  await expect(node(page, "dep:school/schools")).toHaveCount(0);
  await node(page, "platform:school").locator(".cnt").click();
  await expect(node(page, "dep:school/schools")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("platform-registry-layout:student"))).toContain("platform:school");
  await page.reload();
  await expect(node(page, "dep:school/schools")).toBeVisible();
});

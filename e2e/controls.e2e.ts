import { expect, test, type Page } from "@playwright/test";

function waitForReturn(page: Page) {
  // Check every animation frame so a short hit window isn't missed between retries.
  return page.waitForFunction(() => document.getElementById("timing-two")?.dataset.timing === "ready");
}

test("toolbar actions return both hit keys to the court", async ({ page }) => {
  await page.goto("/");
  await page.locator("#start-button").click();
  const sound = page.locator("#sound-button");
  const canvas = page.locator("#game-canvas");
  await sound.click();
  await expect(canvas).toBeFocused();
  await expect(sound).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Space");
  await expect(page.locator("#rally-count")).toHaveText("01");
  await sound.click();
  await expect(canvas).toBeFocused();
  await waitForReturn(page);
  await page.keyboard.press("Enter");
  await expect(page.locator("#rally-count")).toHaveText("02");
  await expect(sound).toHaveAttribute("aria-pressed", "false");
});

test("closing help preserves the previous pause state and restores keyboard play", async ({ page }) => {
  await page.goto("/");
  await page.locator("#start-button").click();
  const shell = page.locator(".app-shell");
  for (const paused of [false, true]) {
    if (paused) {
      await page.keyboard.press("p");
      await expect(shell).toHaveClass(/is-paused/);
    }
    await page.locator("#help-button").click();
    await expect(shell).toHaveClass(/is-paused/);
    await page.keyboard.press("Escape");
    await expect(page.locator("#game-canvas")).toBeFocused();
    if (paused) await expect(shell).toHaveClass(/is-paused/);
    else await expect(shell).not.toHaveClass(/is-paused/);
  }
});

test("a held Enter cannot serve the next point until released", async ({ page }) => {
  await page.goto("/");
  await page.locator("#start-button").click();
  await page.keyboard.press("Space");
  await expect(page.locator("#rally-count")).toHaveText("01");
  await page.keyboard.down("Enter");
  await expect(page.locator("#announcement-message")).toHaveText("P2 发球", { timeout: 8000 });
  // A second keydown without keyup carries the OS auto-repeat flag.
  await page.keyboard.down("Enter");
  await expect(page.locator("#timing-two")).toHaveText("HIT WINDOW");
  await expect(page.locator("#rally-count")).toHaveText("00");
  await page.keyboard.up("Enter");
  await page.keyboard.press("Enter");
  await expect(page.locator("#rally-count")).toHaveText("01");
});

test("the start button remains reachable on short desktop windows", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 480 });
  await page.goto("/");
  await expect(page.locator("#start-button")).toBeInViewport({ ratio: 1 });
  await page.locator("#start-button").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-phase", "serve");
});

test.describe("touch controls", () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const [width, height] of [
    [320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [461, 844], [844, 390],
  ]) {
    test(`separate touch targets, pause and serve at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await page.locator("#start-button").tap();
      const buttons = page.locator(".touch-controls button");
      await expect(buttons).toHaveCount(7);
      await expect(buttons.first()).toBeVisible();
      const problems = await buttons.evaluateAll((nodes) => {
        const stage = document.querySelector(".game-stage")!.getBoundingClientRect();
        const issues: string[] = [];
        for (const [i, button] of nodes.entries()) {
          const a = button.getBoundingClientRect();
          const name = button.getAttribute("aria-label");
          if (a.left < stage.left || a.right > stage.right || a.top < stage.top ||
              a.bottom > stage.bottom || a.bottom > innerHeight) issues.push(name + " clipped");
          if (document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2) !== button) {
            issues.push(name + " covered");
          }
          for (const other of nodes.slice(0, i)) {
            const b = other.getBoundingClientRect();
            if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
              issues.push(name + " overlaps " + other.getAttribute("aria-label"));
            }
          }
        }
        return issues;
      });
      expect(problems).toEqual([]);
      const pause = page.locator(".touch-pause");
      await pause.tap();
      await expect(page.locator(".app-shell")).toHaveClass(/is-paused/);
      await pause.tap();
      await expect(page.locator(".app-shell")).not.toHaveClass(/is-paused/);
      await page.locator(".touch-player--one .touch-hit").tap();
      await expect(page.locator("#rally-count")).toHaveText("01");
      await waitForReturn(page);
      await page.locator(".touch-player--two .touch-hit").tap();
      await expect(page.locator("#rally-count")).toHaveText("02");
    });
  }
});

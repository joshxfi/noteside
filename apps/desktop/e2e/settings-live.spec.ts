import { boot, expect, test } from "./fixtures";

test.describe("settings apply live", () => {
  test("the vim-only insert-escape row shows only with vim on", async ({ page }) => {
    await boot(page, { vimMode: false });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator(".set-panel").waitFor();
    const escRow = page.locator(".set-row", { hasText: "Exit insert mode with" });
    await expect(escRow).toHaveCount(0);

    // Turning vim on from the panel reveals it in place.
    await page.locator(".set-row", { hasText: "Vim mode" }).locator(".set-switch").click();
    await expect(escRow).toHaveCount(1);
  });

  test("j scrolls the focused row into view", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await boot(page, { vimMode: true, theme: "system" }); // the longest panel
    await page.locator(".av-cm .tiptap").click();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Settings" });
    await expect(panel).toBeFocused();
    const last = page.locator(".set-row").last();
    const count = await page.locator(".set-row").count();
    for (let i = 1; i < count; i++) await page.keyboard.press("j");
    await expect(last).toHaveClass(/is-focus/);
    await expect(last).toBeInViewport({ ratio: 0.95 }); // WebKit rounds to 0.999
  });

  test("Tab stays inside the panel, so Esc still closes it", async ({ page }) => {
    await boot(page, { vimMode: false }); // no custom-keys input: Esc there only blurs it
    // Let the editor mount first: its mount focus would take focus from the panel.
    await page.locator(".av-cm .tiptap").click();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Settings" });
    await expect(panel).toBeFocused();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(i % 3 === 2 ? "Shift+Tab" : "Tab");
      await expect
        .poll(() => page.evaluate(() => !!document.activeElement?.closest(".set-panel")))
        .toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(page.locator(".set-panel")).toHaveCount(0);
  });

  test("Enter follows the focused close button", async ({ page }) => {
    await boot(page);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const close = page.locator(".set-x");

    // Direct focus is portable across Safari's "Tab skips buttons" OS setting.
    await close.focus();
    await expect(close).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(page.locator(".set-panel")).toHaveCount(0);
    await expect(page.locator(".thm-cols")).toHaveCount(0);
  });
});

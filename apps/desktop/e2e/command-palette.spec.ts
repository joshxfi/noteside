import { boot, expect, test } from "./fixtures";

test.describe("command palette", () => {
  // Tab used to walk focus out of the overlay to the app behind it, leaving the
  // palette open but deaf to Esc and the arrows.
  test("Tab keeps focus in the palette, so Esc still closes it", async ({ page }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await expect(page.locator(".fnd-input")).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator(".fnd-input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".fnd-panel")).toHaveCount(0);
  });
});

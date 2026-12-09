import { boot, expect, test } from "./fixtures";

test.describe("finder", () => {
  test("Mod-p finds a note by title and opens it", async ({ page }) => {
    await boot(page, { vimMode: false });
    await page.locator(".av-cm .tiptap").click();

    await page.keyboard.press("ControlOrMeta+p");
    await page.locator(".fnd-panel").waitFor();
    await page.locator(".fnd-input").fill("keymap");
    // Wait for the query to filter the list before opening, so Enter can't race
    // the pre-filter selection.
    await expect(page.locator(".fnd-row").first()).toContainText(/keymap/i);
    await page.keyboard.press("Enter");

    await expect(page.locator(".fnd-panel")).toBeHidden();
    // "Keymap" is a seed note; opening it updates the editor's file label.
    await expect(page.locator(".av-file")).toContainText("Keymap");
  });

  // Results lag the query by a debounce + a search; an Enter that lands first
  // used to open the previous query's top row. It now waits for this query's.
  test("Enter right after typing opens a result for the typed query", async ({ page }) => {
    await boot(page, { vimMode: false });
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+p");
    await page.locator(".fnd-panel").waitFor();
    await page.locator(".fnd-input").fill("keymap");
    await page.keyboard.press("Enter"); // no wait for the list to refilter
    await expect(page.locator(".fnd-panel")).toBeHidden();
    await expect(page.locator(".av-file")).toContainText("Keymap");
  });

  test("reopening the finder restores the last query, selected", async ({ page }) => {
    await boot(page, { vimMode: false });
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+p");
    await page.locator(".fnd-input").fill("keymap");
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+p");
    await expect(page.locator(".fnd-input")).toHaveValue("keymap");
    await page.keyboard.type("welcome"); // replaces the selected text
    await expect(page.locator(".fnd-input")).toHaveValue("welcome");
  });
});

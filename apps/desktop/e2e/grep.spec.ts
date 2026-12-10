import { boot, expect, test } from "./fixtures";

test.describe("content search", () => {
  test("greps note bodies and opens a hit", async ({ page }) => {
    await boot(page, { vimMode: false });
    await page.locator(".av-cm .tiptap").click();

    // Open the finder with Mod-p and switch to the content tab, rather than the
    // Mod-Shift-f chord (which collides with CodeMirror's in-note search on Linux).
    await page.keyboard.press("ControlOrMeta+p");
    await page.locator(".fnd-panel").waitFor();
    await page
      .locator(".fnd-tab")
      .filter({ hasText: /content/i })
      .click();

    // "bluffed" appears only in the Thursday note's body.
    await page.locator(".fnd-input").fill("bluffed");
    await expect(page.locator(".fnd-grepline").first()).toContainText(/bluffed/i);

    // Click the hit (deterministic) rather than relying on Enter/selection.
    await page.locator(".fnd-row").first().click();
    await expect(page.locator(".fnd-panel")).toBeHidden();
    await expect(page.locator(".av-file")).toContainText("Thursday");
    // gotoLine maps the hit's source line onto its block — the caret (and so
    // the active-block highlight) must land on the paragraph with the match.
    await expect(page.locator(".av-active-block")).toContainText("bluffed");
  });

  test("an invalid regex says so instead of showing no matches", async ({ page }) => {
    await boot(page, { vimMode: false });
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+p");
    await page.locator(".fnd-panel").waitFor();
    await page
      .locator(".fnd-tab")
      .filter({ hasText: /content/i })
      .click();
    await page.keyboard.press("Shift+Tab"); // plain → regex
    await expect(page.locator(".fnd-grepmode")).toHaveText("regex");
    await page.locator(".fnd-input").fill("foo(");
    await expect(page.locator(".fnd-empty.is-error")).toHaveText("that pattern isn't valid");
  });
});

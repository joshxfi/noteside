import { boot, caretToEnd, expect, test } from "./fixtures";

// Editor settings that apply live through the view's DOM and CSS vars: none
// of them may remount the editor (a remount loses the caret and undo history).
const markEditor = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    (document.querySelector(".av-cm .tiptap") as HTMLElement).dataset.probe = "1";
  });

test.describe("editor settings", () => {
  test("spellcheck is on by default and never reaches code", async ({ page }) => {
    await boot(page);
    await page.locator(".av-item").filter({ hasText: "Rich blocks" }).click();
    await expect(page.locator(".av-file")).toContainText("Rich blocks");
    const view = page.locator(".av-cm .tiptap");
    await expect(view).toHaveAttribute("spellcheck", "true");
    await expect(page.locator(".av-cm pre.av-codeblock")).toHaveAttribute("spellcheck", "false");
  });

  test("inline code opts out of spellcheck", async ({ page }) => {
    await boot(page);
    await caretToEnd(page);
    await page.keyboard.press("Enter");
    await page.keyboard.type("see `teh code` here");
    await expect(page.locator(".av-cm .tiptap code", { hasText: "teh code" })).toHaveAttribute(
      "spellcheck",
      "false",
    );
  });

  test("the switch turns spellcheck off live, with no remount", async ({ page }) => {
    await boot(page);
    const view = page.locator(".av-cm .tiptap");
    await expect(view).toHaveAttribute("spellcheck", "true");
    await markEditor(page);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const sw = page.getByRole("switch", { name: "Check spelling" });
    await expect(sw).toHaveAttribute("aria-checked", "true");
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await expect(view).toHaveAttribute("spellcheck", "false");
    await expect(page.locator('.av-cm .tiptap[data-probe="1"]')).toHaveCount(1);
  });

  test("a stored spellcheck = off applies on boot", async ({ page }) => {
    await boot(page, { spellcheck: false });
    await expect(page.locator(".av-cm .tiptap")).toHaveAttribute("spellcheck", "false");
  });

  test("line width defaults to 760px and steps to full and back", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await boot(page);
    const view = page.locator(".av-cm .tiptap");
    const width = () => view.evaluate((el) => el.getBoundingClientRect().width);
    expect(await width()).toBe(760); // unchanged for everyone who never touches it
    await markEditor(page);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const row = page.locator(".set-row", { hasText: "Line width" });
    await expect(row).toContainText("760px");
    await row.getByRole("button", { name: "Increase line width" }).click();
    await expect(row).toContainText("800px");
    await expect.poll(width).toBe(800);

    // Past 1200px the next step is full: the column fills the editor pane.
    for (let i = 0; i < 10; i++)
      await row.getByRole("button", { name: "Increase line width" }).click();
    await expect(row).toContainText("1200px");
    await row.getByRole("button", { name: "Increase line width" }).click();
    await expect(row).toContainText("full");
    const pane = await page
      .locator(".av-editor-scroll")
      .evaluate((el) => (el as HTMLElement).clientWidth);
    await expect.poll(width).toBe(pane);

    await row.getByRole("button", { name: "Reset line width" }).click();
    await expect(row).toContainText("760px");
    await expect.poll(width).toBe(760);
    await expect(page.locator('.av-cm .tiptap[data-probe="1"]')).toHaveCount(1);
  });
});

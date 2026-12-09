import type { Page } from "@playwright/test";
import { boot, caretToEnd, expect, test } from "./fixtures";

// The markdown-aware clipboard (editor/clipboard.ts). Synthetic clipboard
// events carry a real DataTransfer, so the paste and copy handlers run the
// same code a system clipboard would, without clipboard permissions.

/** Dispatch a paste carrying only the given plain text at the editor caret. */
async function pastePlain(page: Page, text: string): Promise<void> {
  await page.locator(".av-cm .tiptap").evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    el.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
}

/** Dispatch a copy and return what the editor wrote to text/plain. */
async function copyPlain(page: Page): Promise<string> {
  return page.locator(".av-cm .tiptap").evaluate((el) => {
    const data = new DataTransfer();
    el.dispatchEvent(
      new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }),
    );
    return data.getData("text/plain");
  });
}

test.describe("markdown clipboard", () => {
  test("pasting markdown text makes real blocks", async ({ page }) => {
    await boot(page);
    await caretToEnd(page);
    await page.keyboard.press("Enter");
    const content = page.locator(".av-cm .tiptap");

    await pastePlain(page, "## Pasted heading\n\n- first\n- second\n\n- [ ] a task");
    await expect(content.locator("h2", { hasText: "Pasted heading" })).toBeVisible();
    await expect(content.locator("ul li", { hasText: "first" })).toBeVisible();
    await expect(content.locator("ul li", { hasText: "second" })).toBeVisible();
    await expect(
      content.locator('ul[data-type="taskList"] li', { hasText: "a task" }),
    ).toBeVisible();
    // the markers became structure, not text
    await expect(content).not.toContainText("## Pasted");
    await expect(content).not.toContainText("- first");
  });

  test("prose stays a plain paste", async ({ page }) => {
    await boot(page);
    await caretToEnd(page);
    await page.keyboard.press("Enter");
    const content = page.locator(".av-cm .tiptap");
    const lists = await content.locator("ul, ol").count();

    await pastePlain(page, "Thanks for the notes.\n- Josh");
    await expect(content).toContainText("- Josh");
    await expect(content.locator("ul, ol")).toHaveCount(lists);
  });

  test("copying blocks writes markdown to the plain-text clipboard", async ({ page }) => {
    await boot(page);
    await caretToEnd(page);
    await page.keyboard.press("Enter");
    await pastePlain(page, "## Copy me\n\n- alpha\n- beta");
    await expect(page.locator(".av-cm .tiptap ul li", { hasText: "beta" })).toBeVisible();

    await page.keyboard.press("ControlOrMeta+a");
    const text = await copyPlain(page);
    expect(text).toContain("## Copy me");
    expect(text).toContain("- alpha\n- beta");
  });
});

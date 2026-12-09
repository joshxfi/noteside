import type { Page } from "@playwright/test";
import { boot, expect, test } from "./fixtures";

// The `editLink` command (editor/link-editor.ts): a URL popover opened from
// the command palette (its pointer path) or `:link`. Enter applies, an empty
// field removes the link, Esc cancels; focus returns to the editor.

/** A fresh note whose body line reads `text`, caret at its end. */
async function noteWithLine(page: Page, text: string): Promise<void> {
  await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
  const content = page.locator(".av-cm .tiptap");
  await expect(content.locator("h1")).toHaveText("Untitled");
  await page.keyboard.type("Links");
  await expect(content.locator("h1")).toHaveText("Links");
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await expect(content.locator("p").first()).toHaveText(text);
}

async function runFromPalette(page: Page, query: string): Promise<void> {
  await page.keyboard.press("ControlOrMeta+Shift+p");
  await page.locator(".fnd-input").fill(query);
  await page.locator(".fnd-row").filter({ hasText: "Edit link" }).first().click();
}

test.describe("link editing", () => {
  test("links the selected text from the palette", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "see docs");
    const pos = page.locator(".av-stat").nth(1);
    const before = (await pos.textContent()) ?? "";
    for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowLeft");
    await expect(pos).not.toHaveText(before);
    await page.waitForFunction(() => window.getSelection()?.toString() === "docs");

    await runFromPalette(page, "edit link");
    const input = page.locator(".av-linkedit-input");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("");
    await input.fill("https://example.com/docs");
    await input.press("Enter");

    const content = page.locator(".av-cm .tiptap");
    await expect(page.locator(".av-linkedit")).toHaveCount(0);
    await expect(content.locator('a[href="https://example.com/docs"]')).toHaveText("docs");
    await expect(content).toBeFocused();
  });

  test("edits and then removes the link under the caret", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "see docs");
    for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowLeft");
    await page.waitForFunction(() => window.getSelection()?.toString() === "docs");
    await runFromPalette(page, "edit link");
    await page.locator(".av-linkedit-input").fill("https://one.example");
    await page.locator(".av-linkedit-input").press("Enter");
    const content = page.locator(".av-cm .tiptap");
    await expect(content.locator('a[href="https://one.example"]')).toHaveText("docs");

    // a caret inside the link: the popover prefills its address, and a new
    // one applies to the whole link
    const pos = page.locator(".av-stat").nth(1);
    const before = (await pos.textContent()) ?? "";
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(pos).not.toHaveText(before);
    await runFromPalette(page, "edit link");
    const input = page.locator(".av-linkedit-input");
    await expect(input).toHaveValue("https://one.example");
    await input.fill("https://two.example");
    await input.press("Enter");
    await expect(content.locator('a[href="https://two.example"]')).toHaveText("docs");

    // an empty field removes it, keeping the text
    await runFromPalette(page, "edit link");
    await expect(input).toHaveValue("https://two.example");
    await input.fill("");
    await input.press("Enter");
    await expect(content.locator("a")).toHaveCount(0);
    await expect(content.locator("p").first()).toHaveText("see docs");
  });

  test("with no selection, inserts the address as a link", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "read ");
    await runFromPalette(page, "edit link");
    await page.locator(".av-linkedit-input").fill("https://example.org");
    await page.locator(".av-linkedit-input").press("Enter");
    const content = page.locator(".av-cm .tiptap");
    await expect(content.locator('a[href="https://example.org"]')).toHaveText(
      "https://example.org",
    );
    // typing on after the link isn't part of it
    await page.keyboard.type(" now");
    await expect(content.locator("p").first()).toHaveText("read https://example.org now");
    await expect(content.locator("a")).toHaveText("https://example.org");
  });

  test("Esc cancels and hands focus back", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "plain");
    await runFromPalette(page, "edit link");
    const input = page.locator(".av-linkedit-input");
    await input.fill("https://nope.example");
    await input.press("Escape");
    await expect(page.locator(".av-linkedit")).toHaveCount(0);
    const content = page.locator(".av-cm .tiptap");
    await expect(content.locator("a")).toHaveCount(0);
    await expect(content).toBeFocused();
  });
});

import type { Page } from "@playwright/test";
import { boot, expect, test, titleReady } from "./fixtures";

// The Format group in the command table (editor/format.ts): Tiptap's own
// format chords, now owned by the table — listed in the shortcuts sheet,
// palette-runnable, and rebindable, with the stock bindings shielded so an
// unbind really unbinds.

/** A fresh note whose body line reads `text`, caret at its end. */
async function noteWithLine(page: Page, text: string): Promise<void> {
  await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
  const content = page.locator(".av-cm .tiptap");
  await expect(content.locator("h1")).toHaveText("Untitled");
  await titleReady(page);
  await page.keyboard.type("Formats");
  await expect(content.locator("h1")).toHaveText("Formats");
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await expect(content.locator("p").first()).toHaveText(text);
}

async function selectLastWord(page: Page, word: string): Promise<void> {
  const pos = page.locator(".av-stat").nth(1);
  const before = (await pos.textContent()) ?? "";
  for (let i = 0; i < word.length; i++) await page.keyboard.press("Shift+ArrowLeft");
  await expect(pos).not.toHaveText(before);
  await page.waitForFunction((w) => window.getSelection()?.toString() === w, word);
}

test.describe("format commands", () => {
  test("Mod-i toggles italic on the selection, once per press", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "make this lean");
    await selectLastWord(page, "lean");
    const content = page.locator(".av-cm .tiptap");
    await page.keyboard.press("ControlOrMeta+i");
    await expect(content.locator("em")).toHaveText("lean");
    await page.keyboard.press("ControlOrMeta+i");
    await expect(content.locator("em")).toHaveCount(0);
  });

  test("shifted-digit and Alt chords reach their commands", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "an item");
    const content = page.locator(".av-cm .tiptap");
    // Shift-8 arrives as "*": the chord layer reads the base key
    await page.keyboard.press("ControlOrMeta+Shift+8");
    await expect(content.locator("ul li")).toHaveText("an item");
    await page.keyboard.press("ControlOrMeta+Shift+8");
    await expect(content.locator("ul")).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+Alt+2");
    await expect(content.locator("h2")).toHaveText("an item");
  });

  test("the palette runs a format command", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "quote me");
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.locator(".fnd-input").fill("quote");
    await page.locator(".fnd-row").filter({ hasText: "Quote" }).first().click();
    const content = page.locator(".av-cm .tiptap");
    await expect(content.locator("blockquote")).toHaveText("quote me");
    await expect(content).toBeFocused();
  });

  test("an unbound format chord does nothing, Tiptap's own binding included", async ({ page }) => {
    await boot(page, { chords: { italic: "" } });
    await noteWithLine(page, "stay upright");
    await selectLastWord(page, "upright");
    await page.keyboard.press("ControlOrMeta+i");
    const content = page.locator(".av-cm .tiptap");
    // give a stray handler time to act before asserting nothing happened
    await page.waitForTimeout(150);
    await expect(content.locator("em, i")).toHaveCount(0);
    await expect(content.locator("p").first()).toHaveText("stay upright");
  });

  test("recording a shifted digit sees the clash with a format chord", async ({ page }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+/");
    await page.locator(".cheat-search-input").fill("bold");
    await page.keyboard.press("Enter");
    // arrives as "*": recorded by its base key, Mod-Shift-8 (Bulleted list)
    await page.keyboard.press("ControlOrMeta+Shift+8");
    await expect(page.locator(".cheat-conflict")).toContainText("Bulleted list");
  });

  test("the shortcuts sheet lists the Format group", async ({ page }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+/");
    await page.locator(".cheat-search-input").fill("italic");
    await expect(page.getByText("Italic", { exact: true })).toBeVisible();
  });
});

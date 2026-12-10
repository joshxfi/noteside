import { caretToEnd, boot, expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

// A code block's language (editor/code-lang-picker.ts). The pointer path is
// the language label on the block; the keyboard path is the palette and
// `:lang`. Choosing rewrites the fence's info string.
const openRich = async (page: Page) => {
  await page.locator(".av-item").filter({ hasText: "Rich blocks" }).click();
  await expect(page.locator(".av-file")).toContainText("Rich blocks");
};
const openWelcomeAndBack = async (page: Page) => {
  await page.waitForTimeout(1200); // past the autosave debounce
  await page.locator(".av-item").filter({ hasText: "Welcome" }).click();
  await expect(page.locator(".av-file")).toContainText("Welcome");
  await openRich(page);
};
const freshLine = async (page: Page) => {
  await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
  await caretToEnd(page);
  await page.keyboard.press("Enter");
};

test.describe("code block language", () => {
  test("the label opens a picker that relabels the block", async ({ page }) => {
    await boot(page);
    await openRich(page);
    const label = page.locator(".av-codeblock .av-code-lang");
    await expect(label).toHaveText("ts");
    await label.click();

    const picker = page.locator(".av-langpick");
    const input = picker.locator("input");
    await expect(input).toBeFocused();
    // opens on the block's language
    await expect(picker.locator(".av-langpick-row.is-selected")).toHaveText("typescript");
    await page.keyboard.type("pyth");
    await expect(picker.locator(".av-langpick-row").first()).toHaveText("python");
    await page.keyboard.press("Enter");
    await expect(picker).toHaveCount(0);
    await expect(label).toHaveText("python");
    // focus is back in the code block
    await expect(page.locator(".av-cm .tiptap")).toBeFocused();
    await page.keyboard.type("#");
    await expect(page.locator(".av-codeblock code")).toContainText("#");

    await openWelcomeAndBack(page);
    await expect(label).toHaveText("python");
  });

  // The picker opens on `typescript` for a ```ts fence; Enter there must keep
  // the fence as written instead of rewriting it to the canonical name.
  test("choosing the current language keeps an aliased fence", async ({ page }) => {
    await boot(page);
    await openRich(page);
    const label = page.locator(".av-codeblock .av-code-lang");
    await label.click();
    await expect(page.locator(".av-langpick-row.is-selected")).toHaveText("typescript");
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-langpick")).toHaveCount(0);
    await expect(label).toHaveText("ts");
  });

  test("the palette opens the picker for the caret's block", async ({ page }) => {
    await boot(page);
    await freshLine(page);
    await page.keyboard.type("/code");
    await page.keyboard.press("Enter");
    const label = page.locator(".av-codeblock .av-code-lang");
    await expect(label).toHaveText("plain text");
    await page.keyboard.type("let a = 1");

    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.keyboard.type("set language");
    await page.keyboard.press("Enter");
    const picker = page.locator(".av-langpick");
    await expect(picker.locator("input")).toBeFocused();
    await page.keyboard.type("rust");
    await page.keyboard.press("Enter");
    await expect(label).toHaveText("rust");
    await expect(page.locator(".av-codeblock .hljs-keyword").first()).toBeVisible();

    // Esc leaves the language alone and returns to the block
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.keyboard.type("set language");
    await page.keyboard.press("Enter");
    await expect(picker.locator("input")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    await expect(label).toHaveText("rust");
    await expect(page.locator(".av-cm .tiptap")).toBeFocused();

    // plain text clears it
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.keyboard.type("set language");
    await page.keyboard.press("Enter");
    await page.keyboard.type("plain");
    await page.keyboard.press("Enter");
    await expect(label).toHaveText("plain text");
  });

  test("vim: :lang opens the picker for the caret's block", async ({ page }) => {
    await boot(page, { vimMode: true });
    await openRich(page);
    // wait for the click's caret to land (the line:col readout moves)
    const pos = page.locator(".av-stat").nth(1);
    const before = (await pos.textContent()) ?? "";
    await page.locator(".av-codeblock code").click();
    await expect(pos).not.toHaveText(before);

    await page.keyboard.type(":lang");
    await page.keyboard.press("Enter");
    const picker = page.locator(".av-langpick");
    await expect(picker.locator("input")).toBeFocused();
    await page.keyboard.type("go");
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-codeblock .av-code-lang")).toHaveText("go");
    await expect(page.locator(".av-editor")).toHaveAttribute("data-vim-mode", "normal");
    await expect(page.locator(".av-cm .tiptap")).toBeFocused();
  });

  test("outside a code block the command says so", async ({ page }) => {
    await boot(page);
    await freshLine(page);
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.keyboard.type("set language");
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-toast")).toContainText("not in a code block");
    await expect(page.locator(".av-langpick")).toHaveCount(0);
  });
});

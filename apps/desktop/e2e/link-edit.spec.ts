import type { Page } from "@playwright/test";
import { boot, expect, test, titleReady } from "./fixtures";

// The `editLink` command (editor/link-editor.ts): a URL popover opened from
// the command palette (its pointer path) or `:link`. Enter applies, an empty
// field removes the link, Esc cancels; focus returns to the editor.

/** A fresh note whose body line reads `text`, caret at its end. */
async function noteWithLine(page: Page, text: string): Promise<void> {
  await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
  const content = page.locator(".av-cm .tiptap");
  await expect(content.locator("h1")).toHaveText("Untitled");
  await titleReady(page);
  await page.keyboard.type("Links");
  await expect(content.locator("h1")).toHaveText("Links");
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await expect(content.locator("p").first()).toHaveText(text);
}

/** Move the caret (or, with `extend`, the selection head) `n` columns left,
 *  one key at a time, waiting on the editor's line:col readout after each.
 *  Playwright input can outrun ProseMirror's selectionchange handling, and in
 *  WebKit a key pressed just after a popover hands focus back can be dropped,
 *  so a press that didn't move the readout is repeated. Arrow keys are setup
 *  here, not the behaviour under test. */
async function left(page: Page, n: number, extend: boolean): Promise<void> {
  await expect(page.locator(".av-cm .tiptap")).toBeFocused();
  const pos = page.locator(".av-stat").nth(1);
  const col = async () => Number(((await pos.textContent()) ?? "").split(":")[1]);
  const target = (await col()) - n;
  for (let tries = 0; tries < n * 3 && (await col()) > target; tries++) {
    const before = await col();
    await page.keyboard.press(extend ? "Shift+ArrowLeft" : "ArrowLeft");
    await expect
      .poll(col, { timeout: 1000 })
      .toBeLessThan(before)
      .catch(() => {});
  }
  expect(await col()).toBe(target);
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
    await left(page, 4, true);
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
    await left(page, 4, true);
    await page.waitForFunction(() => window.getSelection()?.toString() === "docs");
    await runFromPalette(page, "edit link");
    await page.locator(".av-linkedit-input").fill("https://one.example");
    await page.locator(".av-linkedit-input").press("Enter");
    const content = page.locator(".av-cm .tiptap");
    await expect(content.locator('a[href="https://one.example"]')).toHaveText("docs");

    // a caret inside the link: the popover prefills its address, and a new
    // one applies to the whole link
    await left(page, 2, false);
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

  test("vim: `:link` links a visual selection and lands back in normal mode", async ({ page }) => {
    await boot(page, { vimMode: true });
    // a fresh note opens in insert mode with its title selected
    await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
    const content = page.locator(".av-cm .tiptap");
    await expect(content.locator("h1")).toHaveText("Untitled");
    await titleReady(page);
    await page.keyboard.type("Links");
    await page.keyboard.press("Enter");
    await page.keyboard.type("see docs");
    await page.keyboard.press("Escape");
    const editor = page.locator(".av-editor");
    await expect(editor).toHaveAttribute("data-vim-mode", "normal");
    await page.keyboard.type("vb");
    await expect(editor).toHaveAttribute("data-vim-mode", "visual");
    await page.waitForFunction(() => window.getSelection()?.toString() === "docs");

    await page.keyboard.press(":");
    await page.locator(".av-exbar-input").fill("link");
    await page.keyboard.press("Enter");
    const input = page.locator(".av-linkedit-input");
    await expect(input).toBeFocused();
    await input.fill("https://vim.example");
    await input.press("Enter");

    await expect(content.locator('a[href="https://vim.example"]')).toHaveText("docs");
    await expect(content).toBeFocused();
    await expect(editor).toHaveAttribute("data-vim-mode", "normal");
  });

  test("a word selected inside a link edits the whole link", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "the docs page");
    await left(page, 13, true);
    await page.waitForFunction(() => window.getSelection()?.toString() === "the docs page");
    await runFromPalette(page, "edit link");
    await page.locator(".av-linkedit-input").fill("https://whole.example");
    await page.locator(".av-linkedit-input").press("Enter");
    const content = page.locator(".av-cm .tiptap");
    await expect(content.locator("a")).toHaveText("the docs page");

    // select just "page" (the link's last word) and change the address
    await left(page, 4, true);
    await page.waitForFunction(() => window.getSelection()?.toString() === "page");
    await runFromPalette(page, "edit link");
    await page.locator(".av-linkedit-input").fill("https://other.example");
    await page.locator(".av-linkedit-input").press("Enter");
    await expect(content.locator("a")).toHaveCount(1);
    await expect(content.locator('a[href="https://other.example"]')).toHaveText("the docs page");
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

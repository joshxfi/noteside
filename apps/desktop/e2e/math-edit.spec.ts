import { caretToEnd, boot, expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

// Editing math LaTeX (editor/math-editor.ts). The pointer path is a click on
// the rendered math; the keyboard path is the palette and `:math`. The slash
// menu opens the same editor for a new node.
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

test.describe("math editing", () => {
  test("clicking inline math edits it, Enter applies, and it saves", async ({ page }) => {
    await boot(page);
    await openRich(page);
    const content = page.locator(".av-cm .tiptap");
    const inline = content.locator('[data-type="inline-math"]');
    await inline.click();

    const pop = page.locator(".av-mathpop");
    const input = pop.locator("textarea");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("e^{i\\pi} + 1 = 0");
    await expect(pop.locator(".av-mathpop-preview .katex")).toBeVisible();

    await input.fill("a^2 + b^2");
    await page.keyboard.press("Enter");
    await expect(pop).toHaveCount(0);
    await expect(inline).toHaveAttribute("data-latex", "a^2 + b^2");
    await expect(content).toBeFocused();

    // the caret sits right after the math: typing lands there
    await page.keyboard.type("!");
    await expect(
      content.locator("p", { has: page.locator('[data-type="inline-math"]') }),
    ).toContainText("! sits in the text");

    await openWelcomeAndBack(page);
    await expect(content.locator('[data-type="inline-math"]')).toHaveAttribute(
      "data-latex",
      "a^2 + b^2",
    );
  });

  test("block math: Enter is a newline, Mod-Enter applies, Esc cancels", async ({ page }) => {
    await boot(page);
    await openRich(page);
    const block = page.locator('.av-cm .tiptap [data-type="block-math"]');
    const original = (await block.getAttribute("data-latex")) ?? "";

    await block.click();
    const input = page.locator(".av-mathpop textarea");
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-mathpop")).toHaveCount(0);
    await expect(block).toHaveAttribute("data-latex", original);
    await expect(page.locator(".av-cm .tiptap")).toBeFocused();

    await block.click();
    await input.fill("x");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("+ y");
    await expect(input).toHaveValue("x\n+ y");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.locator(".av-mathpop")).toHaveCount(0);
    await expect(block).toHaveAttribute("data-latex", "x\n+ y");

    await openWelcomeAndBack(page);
    await expect(block).toHaveAttribute("data-latex", "x\n+ y");
  });

  test("a render error shows in the preview, and a $ can't be applied", async ({ page }) => {
    await boot(page);
    await openRich(page);
    await page.locator('.av-cm .tiptap [data-type="inline-math"]').click();
    const pop = page.locator(".av-mathpop");
    await pop.locator("textarea").fill("\\frac{");
    await expect(pop.locator(".av-mathpop-preview.is-error")).toBeVisible();
    await pop.locator("textarea").fill("a$b");
    await expect(pop.locator(".av-mathpop-preview")).toContainText("ends the math at a $");
    await expect(pop.getByRole("button", { name: "Apply" })).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(pop).toBeVisible(); // refused, still open
  });

  test("applying empty LaTeX removes the math", async ({ page }) => {
    await boot(page);
    await openRich(page);
    const inline = page.locator('.av-cm .tiptap [data-type="inline-math"]');
    await inline.click();
    await page.locator(".av-mathpop textarea").fill("");
    await page.locator(".av-mathpop").getByRole("button", { name: "Apply" }).click();
    await expect(inline).toHaveCount(0);
  });

  test("/math block opens the editor and inserts on apply; Esc inserts nothing", async ({
    page,
  }) => {
    await boot(page);
    await freshLine(page);
    const blocks = page.locator('.av-cm .tiptap [data-type="block-math"]');

    await page.keyboard.type("/math"); // the menu closes at a space
    await page.keyboard.press("Enter");
    const input = page.locator(".av-mathpop textarea");
    await expect(input).toBeFocused();
    await expect(blocks).toHaveCount(0); // nothing half-made in the doc
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-mathpop")).toHaveCount(0);
    await expect(blocks).toHaveCount(0);

    await page.keyboard.type("/math"); // the menu closes at a space
    await page.keyboard.press("Enter");
    await expect(input).toBeFocused();
    await page.keyboard.type("x^2");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(blocks).toHaveCount(1);
    await expect(blocks).toHaveAttribute("data-latex", "x^2");
    // the empty line below the math keeps the caret
    await page.keyboard.type("after");
    await expect(page.locator(".av-cm .tiptap > p").last()).toHaveText("after");
  });

  test("/inline math inserts at the caret on Enter", async ({ page }) => {
    await boot(page);
    await freshLine(page);
    await page.keyboard.type("/inline");
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-mathpop textarea")).toBeFocused();
    await page.keyboard.type("y");
    await page.keyboard.press("Enter");
    const inline = page.locator('.av-cm .tiptap [data-type="inline-math"]');
    await expect(inline).toHaveAttribute("data-latex", "y");
    await page.keyboard.type(" done");
    await expect(
      page.locator(".av-cm .tiptap p", { has: page.locator('[data-type="inline-math"]') }),
    ).toContainText("done");
  });

  test("Enter on a selected math node opens the editor", async ({ page }) => {
    await boot(page);
    await openRich(page);
    const content = page.locator(".av-cm .tiptap");
    const inline = content.locator('[data-type="inline-math"]');
    const input = page.locator(".av-mathpop textarea");

    // inline: open + cancel parks the caret after it; ArrowLeft selects it
    await inline.click();
    await page.keyboard.press("Escape");
    await expect(content).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(content.locator('.ProseMirror-selectednode[data-type="inline-math"]')).toHaveCount(
      1,
    );
    await page.keyboard.press("Enter");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("e^{i\\pi} + 1 = 0");
    await page.keyboard.press("Escape");

    // block: cancel parks the caret at the start of the code block after
    // it, and ArrowLeft selects the math
    const block = content.locator('[data-type="block-math"]');
    await block.click();
    await page.keyboard.press("Escape");
    await expect(content).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(content.locator('.ProseMirror-selectednode[data-type="block-math"]')).toHaveCount(
      1,
    );
    await page.keyboard.press("Enter");
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    // Enter opened the editor; it didn't replace the selected node
    await expect(block).toHaveCount(1);
  });

  test("the palette edits the math beside the caret", async ({ page }) => {
    await boot(page);
    await openRich(page);
    const inline = page.locator('.av-cm .tiptap [data-type="inline-math"]');
    // open + cancel parks the caret right after the math
    await inline.click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-mathpop")).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.keyboard.type("edit math");
    await page.keyboard.press("Enter");
    const input = page.locator(".av-mathpop textarea");
    await expect(input).toBeFocused();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("z");
    await page.keyboard.press("Enter");
    await expect(inline).toHaveAttribute("data-latex", "z");
  });

  test("vim: click edits math and normal mode carries on", async ({ page }) => {
    await boot(page, { vimMode: true });
    await openRich(page);
    const inline = page.locator('.av-cm .tiptap [data-type="inline-math"]');
    await inline.click();
    const input = page.locator(".av-mathpop textarea");
    await expect(input).toBeFocused();
    await input.fill("q");
    await page.keyboard.press("Enter");
    await expect(inline).toHaveAttribute("data-latex", "q");
    await expect(page.locator(".av-editor")).toHaveAttribute("data-vim-mode", "normal");
    // `:math` reopens it from the caret beside the node
    await page.keyboard.press("h");
    await page.keyboard.type(":math");
    await page.keyboard.press("Enter");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("q");
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-cm .tiptap")).toBeFocused();
  });
});

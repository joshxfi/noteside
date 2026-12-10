import type { Page } from "@playwright/test";
import { boot, expect, test, titleReady } from "./fixtures";

// Block actions: "Turn into" (editor/turn-into.ts + turn-into-picker.ts) from
// the palette and `:turn`, Duplicate and Delete block, and the grip's block
// menu (editor/block-menu.ts). The keyboard paths run in both engines; the
// grip is a pointer gesture, chromium only (WebKit's synthetic hover over the
// grip has been unreliable, the hover-grip precedent).

const content = (page: Page) => page.locator(".av-cm .tiptap");

/** A fresh note titled "Blocks" whose body lines are `lines`, the caret at
 *  the end of the last one. */
async function noteWithLines(page: Page, lines: string[]): Promise<void> {
  await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
  await expect(content(page).locator("h1")).toHaveText("Untitled");
  await titleReady(page);
  await page.keyboard.type("Blocks");
  await expect(content(page).locator("h1")).toHaveText("Blocks");
  for (const line of lines) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
  await expect(content(page).locator(":scope > p").first()).toHaveText(lines[0]);
}

async function runFromPalette(page: Page, title: string): Promise<void> {
  await page.keyboard.press("ControlOrMeta+Shift+p");
  await page.locator(".fnd-input").fill(title);
  await page.locator(".fnd-row").filter({ hasText: title }).first().click();
}

test.describe("turn into", () => {
  test("the palette turns the caret's paragraph into a heading, one undo away", async ({
    page,
  }) => {
    await boot(page);
    await noteWithLines(page, ["first line", "second line"]);
    await runFromPalette(page, "Turn into");
    const input = page.locator(".av-turninto input");
    await expect(input).toBeFocused();
    await input.fill("heading 2");
    await input.press("Enter");
    await expect(page.locator(".av-turninto")).toHaveCount(0);
    await expect(content(page).locator("h2")).toHaveText("second line");
    await expect(content(page)).toBeFocused();
    // the caret stayed in the block: typing lands at its end
    await page.keyboard.type("!");
    await expect(content(page).locator("h2")).toHaveText("second line!");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(content(page).locator("h2")).toHaveText("second line");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(content(page).locator("h2")).toHaveCount(0);
    await expect(content(page).locator(":scope > p").nth(1)).toHaveText("second line");
  });

  test("a keyword finds the type, and the current type is marked", async ({ page }) => {
    await boot(page);
    await noteWithLines(page, ["a task"]);
    await runFromPalette(page, "Turn into");
    await expect(page.locator(".av-turninto-row.is-current")).toHaveText(/Text/);
    await page.keyboard.type("todo");
    await page.keyboard.press("Enter");
    await expect(content(page).locator('ul[data-type="taskList"] li p')).toHaveText("a task");
  });

  test("Esc closes the picker and changes nothing", async ({ page }) => {
    await boot(page);
    await noteWithLines(page, ["stays text"]);
    await runFromPalette(page, "Turn into");
    await expect(page.locator(".av-turninto input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-turninto")).toHaveCount(0);
    await expect(content(page)).toBeFocused();
    await expect(content(page).locator(":scope > p").first()).toHaveText("stays text");
  });

  test("vim: :turn keeps the picker focused and returns to normal mode", async ({ page }) => {
    await boot(page, { vimMode: true });
    await noteWithLines(page, ["quote me"]);
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-editor")).toHaveAttribute("data-vim-mode", "normal");
    await page.keyboard.type(":turn");
    await page.keyboard.press("Enter");
    const input = page.locator(".av-turninto input");
    await expect(input).toBeFocused();
    await page.keyboard.type("quote");
    await page.keyboard.press("Enter");
    await expect(content(page).locator("blockquote")).toHaveText("quote me");
    await expect(page.locator(".av-editor")).toHaveAttribute("data-vim-mode", "normal");
    await expect(content(page)).toBeFocused();
  });

  test("inside a table the command says no", async ({ page }) => {
    await boot(page);
    await page.locator(".av-item").filter({ hasText: "Rich blocks" }).click();
    const pos = page.locator(".av-stat").nth(1);
    const before = (await pos.textContent()) ?? "";
    await content(page).locator("table td").first().click();
    await expect(pos).not.toHaveText(before);
    await runFromPalette(page, "Turn into");
    await expect(page.locator(".av-toast")).toContainText("can't change type");
    await expect(page.locator(".av-turninto")).toHaveCount(0);
  });
});

test.describe("duplicate and delete block", () => {
  test("the palette duplicates the caret's block and deletes it again", async ({ page }) => {
    await boot(page);
    await noteWithLines(page, ["one", "two"]);
    const paras = content(page).locator(":scope > p");
    await runFromPalette(page, "Duplicate block");
    // a fresh note keeps its trailing empty paragraph below the typed ones
    await expect(paras).toHaveText(["one", "two", "two", ""]);
    await runFromPalette(page, "Delete block");
    await expect(paras).toHaveText(["one", "two", ""]);
  });
});

test.describe("grip block menu", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "pointer gesture: chromium only");

  /** Hover a block and click its grip. */
  async function clickGrip(page: Page, block: ReturnType<Page["locator"]>): Promise<void> {
    await block.hover();
    const grip = page.locator(".av-grip");
    await expect(grip).toHaveClass(/is-visible/);
    await grip.click();
  }

  test("Esc closes the menu, the block stays selected and the editor focused", async ({ page }) => {
    await boot(page);
    await noteWithLines(page, ["one", "two"]);
    await clickGrip(page, content(page).locator(":scope > p").first());
    const menu = page.getByRole("menu", { name: "Block actions" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem").first()).toBeFocused();
    await expect(content(page).locator(":scope > p.ProseMirror-selectednode")).toHaveText("one");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(content(page)).toBeFocused();
    await expect(content(page).locator(":scope > p.ProseMirror-selectednode")).toHaveText("one");
  });

  test("Turn into from the menu converts the block", async ({ page }) => {
    await boot(page);
    await noteWithLines(page, ["one", "two"]);
    await clickGrip(page, content(page).locator(":scope > p").first());
    await page.getByRole("menuitem", { name: /Turn into/ }).click();
    await expect(page.locator(".av-turninto input")).toBeFocused();
    await page.keyboard.type("numbered");
    await page.keyboard.press("Enter");
    await expect(content(page).locator("ol > li")).toHaveText("one");
    await expect(content(page)).toBeFocused();
  });

  test("the menu's arrows and Enter run Move down, Duplicate and Delete", async ({ page }) => {
    await boot(page);
    await noteWithLines(page, ["one", "two"]);
    const paras = content(page).locator(":scope > p");
    await clickGrip(page, paras.first());
    // Turn into, Move up, Move down
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(paras).toHaveText(["two", "one", ""]);

    await clickGrip(page, paras.first());
    await page.getByRole("menuitem", { name: /Duplicate/ }).click();
    await expect(paras).toHaveText(["two", "two", "one", ""]);

    await clickGrip(page, paras.first());
    await page.getByRole("menuitem", { name: /Delete/ }).click();
    await expect(paras).toHaveText(["two", "one", ""]);
  });

  test("vim: the grip opens the menu and Delete hits the gripped block", async ({ page }) => {
    await boot(page, { vimMode: true });
    await noteWithLines(page, ["one", "two", "three"]);
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-editor")).toHaveAttribute("data-vim-mode", "normal");
    const paras = content(page).locator(":scope > p");
    await clickGrip(page, paras.nth(1));
    const menu = page.getByRole("menu", { name: "Block actions" });
    await expect(menu).toBeVisible();
    await expect(content(page).locator(":scope > p.ProseMirror-selectednode")).toHaveText("two");
    await menu.getByRole("menuitem", { name: /Delete/ }).click();
    await expect(paras).toHaveText(["one", "three", ""]);
  });
});

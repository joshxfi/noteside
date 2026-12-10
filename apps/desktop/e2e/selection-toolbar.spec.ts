import type { Page } from "@playwright/test";
import { boot, expect, test, titleReady } from "./fixtures";

// The selection toolbar (editor/selection-toolbar.ts): a format bar over a
// text selection the user made. Keyboard selection and Alt-F10 run in both
// engines; the pointer gestures run in chromium only (WebKit's synthetic
// double-click selects nothing).

const content = (page: Page) => page.locator(".av-cm .tiptap");
const bar = (page: Page) => page.locator(".av-selbar");
const shown = (page: Page) => page.locator(".av-selbar.is-visible");

/** A fresh note whose body line reads `text`, caret at its end. */
async function noteWithLine(page: Page, text: string): Promise<void> {
  await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
  await expect(content(page).locator("h1")).toHaveText("Untitled");
  await titleReady(page);
  await page.keyboard.type("Formats");
  await expect(content(page).locator("h1")).toHaveText("Formats");
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await expect(content(page).locator("p").first()).toHaveText(text);
}

/** Extend the selection `n` columns left with Shift+ArrowLeft, one key at a
 *  time, waiting on the line:col readout (Playwright input can outrun
 *  ProseMirror's selectionchange handling). */
async function selectLeft(page: Page, n: number): Promise<void> {
  const pos = page.locator(".av-stat").nth(1);
  const col = async () => Number(((await pos.textContent()) ?? "").split(":")[1]);
  const target = (await col()) - n;
  for (let tries = 0; tries < n * 3 && (await col()) > target; tries++) {
    const before = await col();
    await page.keyboard.press("Shift+ArrowLeft");
    await expect
      .poll(col, { timeout: 1000 })
      .toBeLessThan(before)
      .catch(() => {});
  }
  expect(await col()).toBe(target);
}

test.describe("selection toolbar", () => {
  test("a keyboard selection shows it; Bold applies and lights up; Esc hides it", async ({
    page,
  }) => {
    await boot(page);
    await noteWithLine(page, "make this bold");
    await expect(shown(page)).toHaveCount(0);
    await selectLeft(page, 4);
    await expect(bar(page)).toHaveClass(/is-visible/);
    await expect(bar(page)).toHaveAttribute("role", "toolbar");

    const bold = bar(page).getByRole("button", { name: "B", exact: true });
    await expect(bold).toHaveAttribute("aria-pressed", "false");
    await bold.click();
    await expect(content(page).locator("p strong")).toHaveText("bold");
    await expect(bold).toHaveAttribute("aria-pressed", "true");
    await expect(bar(page)).toHaveClass(/is-visible/);
    await expect(content(page)).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(shown(page)).toHaveCount(0);
    // the selection stays
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("bold");
  });

  test("typing over the selection hides it", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "replace me");
    await selectLeft(page, 2);
    await expect(bar(page)).toHaveClass(/is-visible/);
    await page.keyboard.type("you");
    await expect(content(page).locator("p").first()).toHaveText("replace you");
    await expect(shown(page)).toHaveCount(0);
  });

  test("tooltips name the user's chords", async ({ page }) => {
    await boot(page, { chords: { italic: "Alt-i" } });
    await noteWithLine(page, "tips here");
    await selectLeft(page, 4);
    await expect(bar(page)).toHaveClass(/is-visible/);
    await expect(bar(page).getByRole("button", { name: "I", exact: true })).toHaveAttribute(
      "title",
      /^Italic \((⌥I|Alt\+I)\)$/,
    );
    // Bold has no default chord here (Mod-b is the sidebar)
    await expect(bar(page).getByRole("button", { name: "B", exact: true })).toHaveAttribute(
      "title",
      "Bold",
    );
  });

  test("Alt-F10 moves focus into it; arrows, Enter and Esc work there", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "lean on it");
    await selectLeft(page, 2);
    await page.keyboard.press("Alt+F10");
    const buttons = bar(page).getByRole("button");
    await expect(buttons.first()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(content(page).locator("p em")).toHaveText("it");
    // focus stays in the toolbar after a press
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(shown(page)).toHaveCount(0);
    await expect(content(page)).toBeFocused();
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("it");
  });

  test("Alt-F10 with nothing selected says so", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "no selection");
    await page.keyboard.press("Alt+F10");
    await expect(page.locator(".av-toast")).toContainText("select some text");
  });

  test("its block-type button opens Turn into", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "a heading soon");
    await selectLeft(page, 4);
    const turn = bar(page).getByRole("button", { name: /Text/ });
    await expect(turn).toBeVisible();
    await turn.click();
    await expect(page.locator(".av-turninto input")).toBeFocused();
    await page.keyboard.type("heading 1");
    await page.keyboard.press("Enter");
    await expect(content(page).locator("h1").nth(1)).toHaveText("a heading soon");
  });

  test("a fresh note's selected title doesn't show it", async ({ page }) => {
    await boot(page);
    await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
    await expect(content(page).locator("h1")).toHaveText("Untitled");
    await page.waitForTimeout(400); // past the settle delay
    await expect(shown(page)).toHaveCount(0);
  });

  test("a find match selected by F3 doesn't show it", async ({ page }) => {
    await boot(page);
    await noteWithLine(page, "needle in a haystack");
    await page.keyboard.press("ControlOrMeta+f");
    await page.locator(".av-find-input").fill("needle");
    await page.keyboard.press("Escape");
    await content(page)
      .locator("p")
      .first()
      .click({ position: { x: 4, y: 4 } });
    await page.waitForTimeout(700); // past the arm window
    await page.keyboard.press("F3");
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe("needle");
    await page.waitForTimeout(400);
    await expect(shown(page)).toHaveCount(0);
  });

  test("vim: never in normal or visual mode", async ({ page }) => {
    await boot(page, { vimMode: true });
    await noteWithLine(page, "vim words here");
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-editor")).toHaveAttribute("data-vim-mode", "normal");
    await page.keyboard.press("0");
    await page.keyboard.press("v");
    await page.keyboard.press("e");
    await expect(page.locator(".av-editor")).toHaveAttribute("data-vim-mode", "visual");
    await page.waitForTimeout(400);
    await expect(shown(page)).toHaveCount(0);
  });

  test.describe("pointer", () => {
    test.skip(({ browserName }) => browserName !== "chromium", "pointer gesture: chromium only");

    test("a double-clicked word shows it; a click elsewhere hides it", async ({ page }) => {
      await boot(page);
      await noteWithLine(page, "pick a word");
      // on "pick": the paragraph's middle is past the end of its text
      await content(page)
        .locator("p")
        .first()
        .dblclick({ position: { x: 8, y: 8 } });
      await expect(bar(page)).toHaveClass(/is-visible/);
      // above the selection, inside the editor
      const barBox = (await bar(page).boundingBox())!;
      const pBox = (await content(page).locator("p").first().boundingBox())!;
      expect(barBox.y + barBox.height).toBeLessThanOrEqual(pBox.y + 2);
      await content(page).locator("h1").click();
      await expect(shown(page)).toHaveCount(0);
    });

    test("not in a code block", async ({ page }) => {
      await boot(page);
      await page.locator(".av-item").filter({ hasText: "Rich blocks" }).click();
      await page.locator(".av-codeblock code").dblclick({ position: { x: 8, y: 8 } });
      // a word really is selected, in the code
      await expect
        .poll(() => page.evaluate(() => window.getSelection()?.toString().trim().length ?? 0))
        .toBeGreaterThan(0);
      await page.waitForTimeout(300);
      await expect(shown(page)).toHaveCount(0);
    });
  });
});

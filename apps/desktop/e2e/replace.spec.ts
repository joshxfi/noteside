import type { Page } from "@playwright/test";
import { boot, expect, test, titleReady } from "./fixtures";

// Find and replace (editor/find.ts + find-bar.tsx): the replace command
// (Mod-Alt-f, `:replace`, the palette) or the bar's chevron shows a replace
// row. Enter replaces the current match and moves on, Mod-Enter replaces all
// in one undo step, and Alt-C/W/R toggle the search options.

// the paragraph under the title (a fresh note keeps a trailing empty one)
const body = (page: Page) => page.locator(".av-cm .tiptap p").first();

/** A fresh note whose body is `text`, with the caret at its end. */
async function freshNote(page: Page, text: string) {
  await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
  await expect(page.locator(".av-cm .tiptap h1")).toHaveText("Untitled");
  await titleReady(page);
  await page.keyboard.type("Replace test");
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await expect(body(page)).toHaveText(text);
}

test.describe("find and replace", () => {
  test("Mod-Alt-f opens the replace row; Enter replaces one, Mod-Enter all, undo restores", async ({
    page,
  }) => {
    await boot(page);
    await freshNote(page, "zebra one zebra two zebra");

    await page.keyboard.press("ControlOrMeta+Alt+f");
    const find = page.locator(".av-find-input");
    const replace = page.locator(".av-replace-input");
    await expect(replace).toBeVisible();
    // no query yet, so the find input has focus
    await expect(find).toBeFocused();
    await find.fill("zebra");
    // the caret ends the last match, which makes it the current one
    await expect(page.locator(".av-find-count")).toHaveText("3/3");

    await replace.fill("ox");
    await page.keyboard.press("Enter");
    await expect(body(page)).toHaveText("zebra one zebra two ox");
    // the next match wraps to the first
    await expect(page.locator(".av-find-count")).toHaveText("1/2");
    await page.keyboard.press("Enter");
    await expect(body(page)).toHaveText("ox one zebra two ox");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(body(page)).toHaveText("ox one ox two ox");
    await expect(page.locator(".av-find-count")).toHaveText("Replaced 1");

    // Esc closes the bar and returns to the editor; each replace undoes alone
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-find")).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(body(page)).toHaveText("ox one zebra two ox");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(body(page)).toHaveText("zebra one zebra two ox");
  });

  test("Replace all is one undo step", async ({ page }) => {
    await boot(page);
    await freshNote(page, "a zebra, b zebra, c zebra");
    await page.keyboard.press("ControlOrMeta+Alt+f");
    await page.locator(".av-find-input").fill("zebra");
    await page.locator(".av-replace-input").fill("");
    await page.getByRole("button", { name: "Replace all" }).click();
    await expect(body(page)).toHaveText("a , b , c ");
    await expect(page.locator(".av-find-count")).toHaveText("Replaced 3");
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(body(page)).toHaveText("a zebra, b zebra, c zebra");
  });

  test("the chevron shows and hides the replace row", async ({ page }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+f");
    const toggle = page.locator(".av-find-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(".av-replace-input")).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".av-replace-input")).toBeVisible();
    // the find input kept focus through the click
    await expect(page.locator(".av-find-input")).toBeFocused();
    await toggle.click();
    await expect(page.locator(".av-replace-input")).toHaveCount(0);
  });

  test("Alt-C, Alt-W and Alt-R toggle the options, and replace honours them", async ({ page }) => {
    await boot(page);
    await freshNote(page, "Zebra zebra zebras");
    await page.keyboard.press("ControlOrMeta+Alt+f");
    const find = page.locator(".av-find-input");
    await find.fill("zebra");
    const count = page.locator(".av-find-count");
    // "3 matches" with no current match, "k/3" once one is current
    await expect(count).toHaveText(/(\/3|^3 matches)$/);

    const matchCase = page.getByRole("button", { name: "Match case" });
    await page.keyboard.press("Alt+c");
    await expect(matchCase).toHaveAttribute("aria-pressed", "true");
    // "2 matches" with no current match, "k/2" once one is current
    await expect(count).toHaveText(/(\/2|^2 matches)$/);
    await page.keyboard.press("Alt+w");
    await expect(page.getByRole("button", { name: "Whole word" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // "1 match" with no current match, "k/1" once one is current
    await expect(count).toHaveText(/(\/1|^1 match)$/);
    // the find input still holds only what was typed
    await expect(find).toHaveValue("zebra");

    await page.locator(".av-replace-input").fill("horse");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(body(page)).toHaveText("Zebra horse zebras");

    // regex with groups, by pointer this time
    await matchCase.click();
    await page.getByRole("button", { name: "Whole word" }).click();
    await page.getByRole("button", { name: "Regular expression" }).click();
    await find.fill("(z)(ebra)");
    await page.locator(".av-replace-input").fill("$2$1");
    await page.getByRole("button", { name: "Replace all" }).click();
    await expect(body(page)).toHaveText("ebraZ horse ebrazs");
  });

  test("an invalid regex says so; Mod-Alt-f inside the bar moves to the replace row; Tab walks it", async ({
    page,
    browserName,
  }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+f");
    const find = page.locator(".av-find-input");
    await find.fill("zebra(");
    await page.keyboard.press("Alt+r");
    await expect(page.locator(".av-find-count")).toHaveText("invalid regex");
    await expect(find).toHaveAttribute("aria-invalid", "true");
    await find.fill("zebra");
    await expect(find).not.toHaveAttribute("aria-invalid", "true");

    await page.keyboard.press("ControlOrMeta+Alt+f");
    const replace = page.locator(".av-replace-input");
    await expect(replace).toBeFocused();
    // WebKit on macOS skips buttons on Tab unless the system's keyboard
    // navigation setting is on, so there it only moves between the two
    // inputs. Linux WebKit (CI) tabs through buttons like Chromium.
    const mac = await page.evaluate(() => /Mac/.test(navigator.platform));
    if (browserName === "webkit" && mac) {
      await page.keyboard.press("Shift+Tab");
      await expect(find).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(replace).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.locator(".av-find")).toHaveCount(0);
      return;
    }
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Replace", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Replace all" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(replace).toBeFocused();
    // Esc from a button closes the bar too
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-find")).toHaveCount(0);
  });

  test("the command palette opens the bar with the replace row", async ({ page }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.keyboard.type("find and replace");
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-replace-input")).toBeVisible();
    await expect(page.locator(".av-find-input")).toBeFocused();
  });

  test("vim: :replace opens the row, and the cursor stays in NORMAL mode on the next match", async ({
    page,
  }) => {
    await boot(page, { vimMode: true });
    await page.locator(".av-cm .tiptap").click();
    const mode = page.locator(".av-mode");
    const stat = page.locator(".av-stat").nth(1);
    // a fresh last line, cursor on its first character
    await page.keyboard.press("G");
    await page.keyboard.press("A");
    await page.keyboard.press("Enter");
    await page.keyboard.type("zebra one zebra two");
    await page.keyboard.press("Escape");
    await page.keyboard.press("0");
    await expect(page.locator(".av-cm .tiptap > *").last()).toHaveText("zebra one zebra two");
    await expect(stat).toHaveText(/:1$/);

    await page.keyboard.press(":");
    await page.locator(".av-exbar-input").fill("replace");
    await page.keyboard.press("Enter");
    const find = page.locator(".av-find-input");
    await expect(find).toBeFocused();
    await find.fill("zebra");
    await page.locator(".av-replace-input").fill("ox");
    // the vim cursor sits ON the first match: Enter replaces that one
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-cm .tiptap > *").last()).toHaveText("ox one zebra two");
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-find")).toHaveCount(0);
    // parked on the next match's start, never in visual mode
    await expect(mode).toHaveText("NORMAL");
    await expect(stat).toHaveText(/:8$/);
    await page.keyboard.press("x");
    await expect(page.locator(".av-cm .tiptap > *").last()).toHaveText("ox one ebra two");
  });
});

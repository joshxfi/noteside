import { boot, expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

// Keyboard navigation of the sidebar note list. The list is ONE focus stop
// (role="tree", aria-activedescendant); the cursor row carries data-cursor,
// set imperatively. The seeded demo notebook's rows, top to bottom: the
// archive (empty), ideas, journal, recipes and work groups, a divider, then
// the root notes with welcome.md open.

const list = (page: Page) => page.locator(".av-list");
const cursorRow = (page: Page) => page.locator(".av-list [data-cursor]");
const editor = (page: Page) => page.locator(".av-cm .tiptap");

async function focusSidebar(page: Page) {
  await page.keyboard.press("ControlOrMeta+Shift+KeyE");
  await expect(list(page)).toBeFocused();
}

test.describe("sidebar keyboard navigation", () => {
  test("the chord focuses the list on the open note; Esc returns to the editor", async ({
    page,
  }) => {
    await boot(page);
    await editor(page).click();
    await focusSidebar(page);
    await expect(list(page)).toHaveAttribute("role", "tree");
    await expect(cursorRow(page)).toHaveCount(1);
    await expect(cursorRow(page)).toHaveClass(/is-active/);
    // aria-activedescendant names the cursor row's id
    const id = await cursorRow(page).getAttribute("id");
    await expect(list(page)).toHaveAttribute("aria-activedescendant", id ?? "");
    await page.keyboard.press("Escape");
    await expect(editor(page)).toBeFocused();
  });

  test("arrows move the cursor, Enter opens the note and hands focus to the editor", async ({
    page,
  }) => {
    await boot(page);
    await focusSidebar(page);
    await page.keyboard.press("Home");
    await expect(cursorRow(page)).toHaveAttribute("data-dir", "archive");
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowUp");
    const title = await cursorRow(page).locator(".av-item-titletext").innerText();
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-file")).toContainText(title);
    await expect(editor(page)).toBeFocused();
  });

  test("Space opens the note and keeps focus in the list", async ({ page }) => {
    await boot(page);
    await focusSidebar(page);
    await page.keyboard.press("End");
    const title = await cursorRow(page).locator(".av-item-titletext").innerText();
    await page.keyboard.press(" ");
    await expect(page.locator(".av-file")).toContainText(title);
    await expect(page.locator(".av-item.is-active .av-item-titletext")).toHaveText(title);
    // the remounted editor yielded: the list still has focus, so ↑ still moves
    await expect(list(page)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(cursorRow(page).locator(".av-item-titletext")).not.toHaveText(title);
  });

  test("← and → collapse, expand and walk between a folder and its notes", async ({ page }) => {
    await boot(page);
    await focusSidebar(page);
    await page.keyboard.press("Home"); // archive
    await page.keyboard.press("ArrowDown"); // ideas
    await page.keyboard.press("ArrowDown"); // ideas/names
    await page.keyboard.press("ArrowDown"); // journal
    const journal = page.locator('.av-grouphead[data-dir="journal"]');
    await expect(journal).toHaveAttribute("data-cursor", "");
    await expect(journal).toHaveAttribute("aria-expanded", "true");

    await page.keyboard.press("ArrowLeft"); // collapse
    await expect(journal).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator('.av-item[data-dir="journal"]')).toHaveCount(0);
    await expect(journal).toHaveAttribute("data-cursor", "");

    await page.keyboard.press("ArrowRight"); // expand
    await expect(journal).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator('.av-item[data-dir="journal"]')).toHaveCount(2);

    await page.keyboard.press("ArrowRight"); // into the first note
    await expect(cursorRow(page)).toHaveAttribute("data-dir", "journal");
    await expect(cursorRow(page)).toHaveClass(/av-item/);

    await page.keyboard.press("ArrowLeft"); // back up to the header
    await expect(journal).toHaveAttribute("data-cursor", "");
  });

  test("F2 renames the cursor note and focus comes back to the list", async ({ page }) => {
    await boot(page);
    await focusSidebar(page);
    await page.keyboard.press("End");
    await page.keyboard.press("F2");
    const input = page.locator(".cfm-input");
    await expect(input).toBeVisible();
    await input.fill("Renamed From The Sidebar");
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-toast")).toContainText("note renamed");
    await expect(
      page.locator(".av-item .av-item-titletext", { hasText: "Renamed From The Sidebar" }),
    ).toHaveCount(1);
    await expect(list(page)).toBeFocused();
  });

  test("Delete asks first, then moves the cursor note to the Trash", async ({ page }) => {
    await boot(page);
    const before = await page.locator(".av-item").count();
    await focusSidebar(page);
    await page.keyboard.press("End");
    const title = await cursorRow(page).locator(".av-item-titletext").innerText();
    await page.keyboard.press("Delete");
    await expect(page.locator(".cfm-title")).toContainText(title);
    await page.locator(".cfm-btn", { hasText: "Move to Trash" }).click();
    await expect(page.locator(".av-toast")).toContainText(`Moved “${title}” to Trash`);
    await expect(page.locator(".av-item")).toHaveCount(before - 1);
    // focus returns to the list with the cursor on a neighbouring row
    await expect(list(page)).toBeFocused();
    await expect(cursorRow(page)).toHaveCount(1);
  });

  test("the palette's Focus the sidebar lands in the list, not back in the editor", async ({
    page,
  }) => {
    await boot(page);
    await editor(page).click();
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await expect(page.locator(".fnd-input")).toBeFocused();
    await page.keyboard.type("focus the sidebar");
    await page.keyboard.press("Enter");
    await expect(list(page)).toBeFocused();
    await expect(cursorRow(page)).toHaveCount(1);
  });

  test(":sidebar in vim mode focuses the list", async ({ page }) => {
    await boot(page, { vimMode: true });
    await editor(page).click();
    await page.keyboard.press("Escape");
    await page.keyboard.press(":");
    const ex = page.locator(".av-exbar-input");
    await expect(ex).toBeFocused();
    await ex.fill("sidebar");
    await page.keyboard.press("Enter");
    await expect(list(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(editor(page)).toBeFocused();
  });

  test("the chord opens a collapsed sidebar and focuses it", async ({ page }) => {
    await boot(page);
    await editor(page).click();
    await page.keyboard.press("ControlOrMeta+b");
    await expect(page.locator(".av-sidebar")).toHaveClass(/is-collapsed/);
    await focusSidebar(page);
    await expect(page.locator(".av-sidebar")).not.toHaveClass(/is-collapsed/);
    await expect(cursorRow(page)).toHaveCount(1);
  });

  test("a delete the trash refuses still returns to the list after the second dialog", async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem("noteside:mock-trash-fails", "1"));
    await boot(page);
    await focusSidebar(page);
    await page.keyboard.press("End");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Enter"); // Move to Trash → refused
    const panel = page.locator(".cfm-panel");
    await expect(panel).toContainText("Couldn't move");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(list(page)).toBeFocused();
  });

  test("typing letters jumps to the next matching title", async ({ page }) => {
    await boot(page);
    await focusSidebar(page);
    await page.keyboard.press("Home");
    await page.keyboard.type("wor");
    await expect(cursorRow(page)).toHaveAttribute("data-dir", "work");
    await expect(cursorRow(page)).toHaveClass(/av-grouphead/);
  });
});

test.describe("sidebar keyboard navigation (virtualized list)", () => {
  test("the cursor scrolls far rows into view and Enter opens them", async ({ page }) => {
    // /demo-large seeds 150 notes, past the virtualization threshold.
    await page.addInitScript(() => {
      localStorage.setItem("noteside:lastNotebook", "/demo-large");
      localStorage.setItem("noteside:config", JSON.stringify({ vimMode: false, theme: "light" }));
    });
    await page.goto("/");
    await page.locator(".av-editor").waitFor();
    await focusSidebar(page);
    await page.keyboard.press("End");
    // the last row was not rendered before the virtualizer scrolled to it
    await expect(cursorRow(page)).toBeVisible();
    await expect(cursorRow(page).locator(".av-item-titletext")).toHaveText("Note 150");
    await page.keyboard.press("Home");
    await expect(cursorRow(page)).toHaveAttribute("data-dir", "batch");
    await page.keyboard.press("PageDown");
    await page.keyboard.press("PageDown");
    await page.keyboard.press("PageDown");
    const title = await cursorRow(page).locator(".av-item-titletext").innerText();
    await expect(cursorRow(page)).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-file")).toContainText(title);
  });
});

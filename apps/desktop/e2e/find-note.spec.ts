import { boot, expect, test, titleReady } from "./fixtures";

// In-note find (editor/find.ts + find-bar.tsx over prosemirror-search):
// Mod-f toggles the bar, Enter/F3 cycle matches, Esc closes the bar but keeps
// the highlights lit (hlsearch parity), ✕ clears them.
test.describe("find in note", () => {
  test("Mod-f finds, cycles, persists highlights on close, clears on ✕", async ({ page }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();

    await page.keyboard.press("ControlOrMeta+f");
    const input = page.locator(".av-find-input");
    await expect(input).toBeFocused();
    await input.fill("the");
    const matches = page.locator(".ProseMirror-search-match");
    await expect(matches.first()).toBeVisible();

    // Enter selects the first match (it becomes the styled active match)
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-find-count")).toHaveText(/^\d+\/\d+$/);
    await expect(page.locator(".ProseMirror-active-search-match")).toHaveCount(1);

    // Esc closes the bar; the highlights stay (hlsearch parity) and F3 cycles
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-find")).toHaveCount(0);
    await expect(page.locator(".ProseMirror-active-search-match")).toHaveCount(1);
    await page.keyboard.press("F3");
    await expect(page.locator(".ProseMirror-active-search-match")).toHaveCount(1);

    // reopen and clear via ✕ — highlights gone
    await page.keyboard.press("ControlOrMeta+f");
    await page.locator(".av-find-close").click();
    await expect(page.locator(".av-find")).toHaveCount(0);
    await expect(page.locator(".ProseMirror-search-match")).toHaveCount(0);
  });

  test("a one-line selection seeds the query", async ({ page }) => {
    await boot(page);
    await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
    const content = page.locator(".av-cm .tiptap");
    await expect(content.locator("h1")).toHaveText("Untitled");
    await titleReady(page);
    await page.keyboard.type("Seeds");
    await page.keyboard.press("Enter");
    await page.keyboard.type("alpha beta alpha");
    await expect(page.locator(".av-stat").nth(1)).toHaveText("2:17");
    // select the last word; the line:col readout moves once the editor has the
    // selection, so Mod-f can't race a not-yet-processed selectionchange
    const pos = page.locator(".av-stat").nth(1);
    const [line, col] = ((await pos.textContent()) ?? "").split(":").map(Number);
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
    await expect(pos).toHaveText(`${line}:${col - 5}`);

    await page.keyboard.press("ControlOrMeta+f");
    await expect(page.locator(".av-find-input")).toHaveValue("alpha");
    await expect(
      page.locator(".ProseMirror-search-match, .ProseMirror-active-search-match"),
    ).toHaveCount(2);
  });

  test("the command palette opens the bar with its input focused", async ({ page }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.keyboard.type("find in note");
    await page.keyboard.press("Enter");
    await expect(page.locator(".av-find-input")).toBeFocused();
  });

  test("Mod-f toggles closed from inside the bar", async ({ page }) => {
    await boot(page);
    await page.locator(".av-cm .tiptap").click();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(page.locator(".av-find-input")).toBeFocused();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(page.locator(".av-find")).toHaveCount(0);
  });
});

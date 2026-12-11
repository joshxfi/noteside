import { boot, expect, test } from "./fixtures";

test.describe("new note", () => {
  test("the sidebar button creates and opens an untitled note", async ({ page }) => {
    await boot(page, { vimMode: false });
    await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
    // A fresh note is titled "Untitled" and opens in the editor.
    await expect(page.locator(".av-file")).toContainText("Untitled");
    await expect(page.locator(".av-item.is-active")).toContainText("Untitled");
    // the window title names the open note and its notebook
    await expect(page).toHaveTitle("Untitled · demo-notebook");
  });

  // The mount selects the "Untitled" heading, so typing replaces it instead of
  // landing in front of it ("GroceriesUntitled").
  test("typing into a fresh note replaces its title", async ({ page }) => {
    await boot(page, { vimMode: false });
    await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
    const title = page.locator(".av-cm .tiptap > h1").first();
    await expect(title).toHaveText("Untitled");
    // the mount's selection + focus land after the heading renders
    await expect(page.locator(".av-cm .tiptap")).toBeFocused();
    await page.keyboard.type("Groceries");
    await expect(title).toHaveText("Groceries");
  });

  test("vim: a fresh note starts in insert mode with its title selected", async ({ page }) => {
    await boot(page, { vimMode: true });
    await page.locator(".av-sidefoot").getByRole("button", { name: "New note" }).click();
    const title = page.locator(".av-cm .tiptap > h1").first();
    await expect(title).toHaveText("Untitled");
    await expect(page.locator(".av-mode")).toHaveText("Insert");
    await expect(page.locator(".av-cm .tiptap")).toBeFocused();
    await page.keyboard.type("Groceries");
    await expect(title).toHaveText("Groceries");
    await page.keyboard.press("Escape");
    await expect(page.locator(".av-mode")).toHaveText("Normal");
  });
});

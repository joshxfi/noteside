import { boot, expect, test } from "./fixtures";

// `set theme = system` follows prefers-color-scheme. emulateMedia flips the
// media query live, which fires the same matchMedia change event the OS does.
const paperVar = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.documentElement.style.getPropertyValue("--paper").trim());

test.describe("system theme", () => {
  test("follows the OS setting live, with no editor remount", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await boot(page, { theme: "system" });
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "dark");

    // Mark the editor's DOM node: a remount would replace it.
    await page.evaluate(() => {
      (document.querySelector(".av-cm .tiptap") as HTMLElement).dataset.probe = "1";
    });

    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).toHaveAttribute("data-theme", "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(page.locator('.av-cm .tiptap[data-probe="1"]')).toHaveCount(1);
  });

  test("a reload paints the slot the OS asks for from the first frame", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await boot(page, { theme: "system", darkTheme: "dracula" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => paperVar(page)).not.toBe(""); // the mirror now holds both slots

    // Record every data-theme write from before the head script runs.
    await page.addInitScript(() => {
      const seen: (string | null)[] = [];
      (window as unknown as { seen: typeof seen }).seen = seen;
      new MutationObserver((records) => {
        for (const r of records) seen.push((r.target as Element).getAttribute("data-theme"));
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-theme"] });
    });
    const seen = () => page.evaluate(() => (window as unknown as { seen: (string | null)[] }).seen);

    // The OS turned light between launches: no dark frame on the way up.
    await page.emulateMedia({ colorScheme: "light" });
    await page.reload();
    await page.locator(".av-editor").waitFor();
    expect((await seen())[0]).toBe("light");
    expect(await seen()).not.toContain("dark");

    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await page.locator(".av-editor").waitFor();
    expect((await seen())[0]).toBe("dark");
    expect(await seen()).not.toContain("light");
  });

  test("a fixed theme ignores the OS setting", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await boot(page, { theme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("the picker's System row is reachable by keyboard and by pointer", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await boot(page, { theme: "light" });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator(".set-panel").waitFor();
    await page.getByRole("button", { name: /Noteside Light/ }).click();
    const system = page.getByRole("option", { name: /System/ });
    await expect(system).toBeVisible();

    // The picker opens on Noteside Light (the top of the light column); one ↑
    // reaches System, which previews the OS-dark slot.
    await page.keyboard.press("ArrowUp");
    await expect(system).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.keyboard.press("Enter");
    await expect(page.locator(".thm-cols")).toHaveCount(0);

    // Back in Settings, the two slot rows show; the dark slot reuses the picker
    // with only the dark column.
    await expect(page.locator(".set-row", { hasText: "Light theme" })).toBeVisible();
    const darkRow = page.locator(".set-row", { hasText: "Dark theme" });
    await darkRow.getByRole("button").click();
    await expect(page.getByRole("dialog", { name: "Choose the dark theme" })).toBeVisible();
    await expect(page.locator(".thm-col")).toHaveCount(1);
    await expect(page.locator(".thm-system")).toHaveCount(0);
    await page.locator(".thm-row", { hasText: "Dracula" }).click();

    // The OS is dark, so the new dark slot paints at once.
    await expect.poll(() => paperVar(page)).not.toBe("");
    await expect(darkRow).toContainText("Dracula");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect.poll(() => paperVar(page)).toBe("");

    // And by pointer: reopen the picker from the Theme row and click a theme.
    await page.getByRole("button", { name: /System/ }).click();
    await page.locator(".thm-row", { hasText: "Noteside Dark" }).click();
    await expect(page.locator(".set-row", { hasText: "Light theme" })).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });

  test("Esc from a slot picker restores the theme the OS is showing", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await boot(page, { theme: "system" });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator(".set-row", { hasText: "Dark theme" }).getByRole("button").click();
    // Highlighting a dark theme previews it even though the OS is light…
    await page.locator(".thm-row", { hasText: "Dracula" }).hover();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    // …and leaving without a pick goes back to the light slot.
    await page.keyboard.press("Escape");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });
});

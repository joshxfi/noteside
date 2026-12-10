import { test as base, expect, type Page } from "@playwright/test";

// The mock backend persists to two localStorage keys. Seeding them before the
// app boots (via addInitScript) skips onboarding (a non-null config makes
// isFirstLaunch false) and the notebook picker (a lastNotebook opens the seeded
// /demo-notebook + its first note) — so a test lands directly in the editor with
// a controlled config. Each Playwright context has fresh storage, so tests stay
// isolated. Config is a Partial<Config>; only the fields a test asserts on matter.
export type BootConfig = {
  vimMode?: boolean;
  /** A theme id, label, or the light/dark aliases (resolveThemeId normalizes). */
  theme?: string;
  [key: string]: unknown;
};

const DEFAULT_CONFIG: BootConfig = {
  vimMode: false,
  theme: "light",
};

export async function boot(page: Page, config: BootConfig = {}): Promise<void> {
  await page.addInitScript(
    (cfg) => {
      localStorage.setItem("noteside:lastNotebook", "/demo-notebook");
      localStorage.setItem("noteside:config", JSON.stringify(cfg));
    },
    { ...DEFAULT_CONFIG, ...config },
  );
  await page.goto("/");
  await page.locator(".av-editor").waitFor();
}

/** Collapse the caret to the very end of the document (non-vim path).
 *  The waitForFunction matters: ArrowRight collapses the NATIVE selection
 *  asynchronously, and a keypress racing that sync lands on the stale
 *  selection (the flakiest bug this suite ever had). */
export async function caretToEnd(page: Page): Promise<void> {
  await page.locator(".av-cm .tiptap").click();
  // Retry loop: a stale queued selectionchange can swallow one collapse — a
  // fresh press pair always lands within an attempt or two.
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ArrowRight");
    try {
      await page.waitForFunction(() => window.getSelection()?.isCollapsed === true, undefined, {
        timeout: 1000,
      });
      return;
    } catch {
      /* selection still ranged — press again */
    }
  }
  throw new Error("caretToEnd: the selection never collapsed");
}

/** Wait until a fresh note's editor has focus with "Untitled" selected. The
 *  h1 renders before the mount focus selects it, and keys typed in between
 *  land in the old caret position and are then overwritten by the selection. */
export async function titleReady(page: Page): Promise<void> {
  await expect(page.locator(".av-cm .tiptap")).toBeFocused();
  await page.waitForFunction(() => window.getSelection()?.toString() === "Untitled");
}

export { base as test, expect };

/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bootMirror, resolveThemeVars, SYSTEM_THEME, THEME_VARS, THEMES } from "./themes";

// index.html's pre-paint script can't import themes.ts (it runs before any
// bundle), so it carries its own copy of the var allowlist and value regex.
// These tests keep the copy honest: the list must equal THEME_VARS, and every
// value the app can ever write (all bundled schemes) must pass the regex.
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function extract(name: string, re: RegExp): string {
  const m = html.match(re);
  if (!m) throw new Error(`${name} not found in index.html`);
  return m[1];
}

describe("boot-theme script", () => {
  it("allowlists exactly THEME_VARS", () => {
    const list = extract("BOOT_VARS", /var BOOT_VARS = \[([\s\S]*?)\];/);
    const names = [...list.matchAll(/"(--[a-z0-9-]+)"/g)].map((m) => m[1]);
    expect(names).toEqual([...THEME_VARS]);
  });

  it("accepts every value the bundled themes produce", () => {
    const src = extract("BOOT_VALUE", /var BOOT_VALUE = \/(.+)\/;/);
    const re = new RegExp(src);
    for (const theme of THEMES) {
      for (const [k, v] of Object.entries(resolveThemeVars(theme))) {
        expect(re.test(v), `${theme.id} ${k}=${v}`).toBe(true);
      }
    }
  });

  describe("painting", () => {
    // Run the real head script against fakes: the inline <script> without a src.
    const script = extract("head script", /<script>([\s\S]*?)<\/script>/);
    function paint(mirror: unknown, dark: boolean | null) {
      const attrs: Record<string, string> = {};
      const vars: Record<string, string> = {};
      const root = {
        classList: { add() {} },
        setAttribute: (k: string, v: string) => void (attrs[k] = v),
        style: { setProperty: (k: string, v: string) => void (vars[k] = v) },
      };
      const window: Record<string, unknown> = {};
      if (dark !== null)
        window.matchMedia = (q: string) => ({
          matches: q === "(prefers-color-scheme: dark)" && dark,
        });
      const storage = { getItem: () => JSON.stringify(mirror) };
      new Function("window", "document", "localStorage", "location", script)(
        window,
        { documentElement: root },
        storage,
        { search: "" },
      );
      return { mode: attrs["data-theme"], vars };
    }
    const choice = {
      theme: SYSTEM_THEME,
      lightTheme: "github-light",
      darkTheme: "catppuccin-mocha",
    };
    const varsOf = (id: string) => resolveThemeVars(THEMES.find((t) => t.id === id)!);

    it("paints the dark slot when the OS is dark, whatever it was at write time", () => {
      const got = paint(bootMirror(choice, false), true);
      expect(got.mode).toBe("dark");
      expect(got.vars).toEqual(varsOf("catppuccin-mocha"));
    });

    it("paints the light slot when the OS is light", () => {
      const got = paint(bootMirror(choice, true), false);
      expect(got.mode).toBe("light");
      expect(got.vars).toEqual(varsOf("github-light"));
    });

    it("falls back to the write-time paint without matchMedia", () => {
      const got = paint(bootMirror(choice, true), null);
      expect(got.mode).toBe("dark");
      expect(got.vars).toEqual(varsOf("catppuccin-mocha"));
    });

    it("still paints a mirror written before system themes existed", () => {
      const old = { id: "dracula", mode: "dark", vars: varsOf("dracula") };
      expect(paint(old, false)).toEqual({ mode: "dark", vars: varsOf("dracula") });
    });

    it("paints a builtin slot with no inline vars", () => {
      const got = paint(bootMirror({ ...choice, lightTheme: "noteside-light" }, false), false);
      expect(got).toEqual({ mode: "light", vars: {} });
    });
  });

  it("rejects a url() or a script-shaped value", () => {
    const src = extract("BOOT_VALUE", /var BOOT_VALUE = \/(.+)\/;/);
    const re = new RegExp(src);
    for (const bad of [
      "url(http://x/y)",
      "red; background: url(x)",
      "a\\b",
      "'x'",
      "x".repeat(121),
    ]) {
      expect(re.test(bad), bad).toBe(false);
    }
  });
});

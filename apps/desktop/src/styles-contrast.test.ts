/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The builtin themes are hex literals in styles.css, the visual source of
// truth. This reads the two [data-theme] blocks and checks the text tokens
// against the surfaces they sit on, with WCAG 2 contrast (sRGB → relative
// luminance). base16 themes are covered in themes.test.ts.
const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

/** Each literal token in a [data-theme] block, as its relative luminance.
 *  Derived tokens (color-mix) are skipped. */
function block(mode: "light" | "dark"): Record<string, number> {
  const m = css.match(new RegExp(`\\[data-theme="${mode}"\\] \\{([\\s\\S]*?)\\n\\}`));
  if (!m) throw new Error(`[data-theme="${mode}"] block not found`);
  const out: Record<string, number> = {};
  for (const d of m[1].matchAll(/(--[a-z0-9-]+):\s*#([0-9a-f]{6});/gi)) {
    out[d[1]] = luminance(d[2]);
  }
  return out;
}

function luminance(hex: string): number {
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
}

const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe("builtin palette parses", () => {
  // A token rewritten in another notation would silently drop out of the
  // contrast checks below, so pin that every one of them is still read.
  for (const mode of ["light", "dark"] as const) {
    it(`${mode} block has every primitive the checks read`, () => {
      const t = block(mode);
      for (const k of ["--paper", "--paper-2", "--paper-3", "--ink", "--ink-soft", "--ink-mute"]) {
        expect(t[k], k).toBeTypeOf("number");
      }
    });
  }
});

describe("--ink-faint is for glyphs only", () => {
  // --ink-faint sits near 3:1, too low for text. Text takes --ink-mute; these
  // rules color icons and arrows. A new `color: var(--ink-faint)` fails here
  // so the choice is made on purpose.
  const GLYPHS = [
    ".av-grouphead .av-chev",
    ".av-cfg-glyph",
    ".av-grip",
    ".set-selectarrow",
    ".nb-openicon",
    ".cheat-search-glyph",
  ];
  it("colors no text", () => {
    const users = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((r) => /(^|;|\s)color:\s*var\(--ink-faint\)/.test(r[2]))
      .map((r) => r[1].replace(/\/\*[\s\S]*?\*\//g, "").trim());
    expect(users).toEqual(GLYPHS);
  });
});

describe("builtin text contrast", () => {
  for (const mode of ["light", "dark"] as const) {
    const t = block(mode);
    for (const ink of ["--ink", "--ink-soft", "--ink-mute"]) {
      // --paper-3 is the hover surface. The color-mix row fills (hover, the open
      // note, a picker's selected row) measured 4.60:1 or more for --ink-mute.
      for (const surface of ["--paper", "--paper-2", "--paper-3"]) {
        it(`${mode} ${ink} on ${surface} is at least 4.5:1`, () => {
          expect(ratio(t[ink], t[surface])).toBeGreaterThanOrEqual(4.5);
        });
      }
    }

    it(`${mode} keeps the ink hierarchy: soft reads stronger than mute`, () => {
      expect(ratio(t["--ink-soft"], t["--paper"])).toBeGreaterThan(
        ratio(t["--ink-mute"], t["--paper"]),
      );
    });
  }
});

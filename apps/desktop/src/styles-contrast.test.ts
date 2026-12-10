/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The builtin themes are oklch literals in styles.css, the visual source of
// truth. This reads the two [data-theme] blocks and checks the text tokens
// against the surfaces they sit on, with WCAG 2 contrast (oklch → linear sRGB →
// relative luminance). base16 themes are covered in themes.test.ts.
const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

function block(mode: "light" | "dark"): Record<string, [number, number, number]> {
  const m = css.match(new RegExp(`\\[data-theme="${mode}"\\] \\{([\\s\\S]*?)\\n\\}`));
  if (!m) throw new Error(`[data-theme="${mode}"] block not found`);
  const out: Record<string, [number, number, number]> = {};
  for (const d of m[1].matchAll(/(--[a-z0-9-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)) {
    out[d[1]] = [Number(d[2]), Number(d[3]), Number(d[4])];
  }
  return out;
}

function luminance([L, C, H]: [number, number, number]): number {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h),
    b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  // Quantize to 8-bit sRGB like the screen does, then back to linear.
  const q = (lin: number) => {
    const enc = lin <= 0.0031308 ? 12.92 * lin : 1.055 * lin ** (1 / 2.4) - 0.055;
    const c = Math.round(clamp(enc) * 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const r = q(clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s));
  const g = q(clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s));
  const bl = q(clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s));
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

const ratio = (fg: [number, number, number], bg: [number, number, number]) => {
  const a = luminance(fg),
    b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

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

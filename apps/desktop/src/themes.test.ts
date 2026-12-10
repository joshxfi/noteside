import { describe, expect, it } from "vitest";
import {
  applyThemeVars,
  type Base16Palette,
  bootMirror,
  choiceFromBootMirror,
  contrast,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  DEFAULT_THEME,
  effectiveTheme,
  MUTE_MIN,
  SOFT_OVER_MUTE,
  resolveConcreteThemeId,
  resolveThemeId,
  SYSTEM_THEME,
  schemeToPalette,
  THEME_VARS,
  type Theme,
  themeById,
  THEMES,
} from "./themes";

// A full, well-formed base16 palette (a monotonic dark ramp + accents) to tweak.
const ramp = (): Base16Palette => ({
  base00: "#101010",
  base01: "#202020",
  base02: "#303030",
  base03: "#606060",
  base04: "#a8a8a8", // a step above base03 once that lifts to 4.5:1
  base05: "#d0d0d0",
  base06: "#e8e8e8",
  base07: "#ffffff",
  base08: "#e05050",
  base09: "#e0a050",
  base0a: "#e0e050",
  base0b: "#50e050",
  base0c: "#50e0e0",
  base0d: "#5080e0",
  base0e: "#a050e0",
  base0f: "#a06050",
});

describe("theme registry", () => {
  it("ships the two Noteside builtins first, then the curated base16 schemes", () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(30);
    // builtins lead the list (the default no-override render path)
    expect(THEMES[0].kind).toBe("builtin");
    expect(THEMES[1].kind).toBe("builtin");
    const ids = THEMES.map((t) => t.id);
    for (const id of [
      "noteside-light",
      "noteside-dark",
      "catppuccin-mocha",
      "gruvbox-dark",
      "dracula",
      "github-light",
    ]) {
      expect(ids).toContain(id);
    }
    // a healthy mix of both polarities for the two-column picker
    expect(THEMES.filter((t) => t.mode === "dark").length).toBeGreaterThanOrEqual(10);
    expect(THEMES.filter((t) => t.mode === "light").length).toBeGreaterThanOrEqual(10);
  });

  it("gives every theme a 3-color preview and a valid mode", () => {
    for (const t of THEMES) {
      expect(t.preview).toHaveLength(3);
      expect(["light", "dark"]).toContain(t.mode);
      if (t.kind === "base16") {
        expect(t.scheme).toBeDefined();
        // all 16 base slots present and hex
        for (let i = 0; i < 16; i++) {
          const key = `base${i.toString(16).padStart(2, "0")}` as keyof Base16Palette;
          expect(t.scheme!.palette[key]).toMatch(/^#[0-9a-f]{6}$/i);
        }
      }
    }
  });

  it("DEFAULT_THEME is a real builtin", () => {
    expect(themeById(DEFAULT_THEME).kind).toBe("builtin");
  });
});

describe("themeById + resolveThemeId", () => {
  it("resolves the light/dark aliases to the Noteside builtins", () => {
    expect(themeById("light").id).toBe("noteside-light");
    expect(themeById("dark").id).toBe("noteside-dark");
    expect(resolveThemeId("light")).toBe("noteside-light");
    expect(resolveThemeId("Dark")).toBe("noteside-dark");
  });

  it("matches by id and by label (case/space-insensitive)", () => {
    expect(resolveThemeId("catppuccin-mocha")).toBe("catppuccin-mocha");
    expect(resolveThemeId("Catppuccin Mocha")).toBe("catppuccin-mocha");
  });

  it("returns null for an unknown id (parse leaves the current value)", () => {
    expect(resolveThemeId("no-such-theme")).toBeNull();
  });

  it("falls back to the default theme on an unknown id", () => {
    expect(themeById("no-such-theme").id).toBe(DEFAULT_THEME);
  });
});

describe("system theme", () => {
  const choice = { theme: SYSTEM_THEME, lightTheme: "github-light", darkTheme: "dracula" };

  it("resolves system (and auto) as a theme value but never as a slot", () => {
    expect(resolveThemeId("system")).toBe(SYSTEM_THEME);
    expect(resolveThemeId(" System ")).toBe(SYSTEM_THEME);
    expect(resolveThemeId("auto")).toBe(SYSTEM_THEME);
    expect(resolveConcreteThemeId("system")).toBeNull();
    expect(resolveConcreteThemeId("dark")).toBe("noteside-dark");
  });

  it("picks the slot by the OS setting", () => {
    expect(effectiveTheme(choice, false).id).toBe("github-light");
    expect(effectiveTheme(choice, true).id).toBe("dracula");
  });

  it("ignores the OS setting and the slots for a fixed theme", () => {
    const fixed = { ...choice, theme: "nord" };
    expect(effectiveTheme(fixed, false).id).toBe("nord");
    expect(effectiveTheme(fixed, true).id).toBe("nord");
  });

  it("round-trips the choice through the boot mirror", () => {
    expect(choiceFromBootMirror(bootMirror(choice, true))).toEqual(choice);
    // A fixed theme records no slots; the defaults fill them.
    expect(choiceFromBootMirror(bootMirror({ ...choice, theme: "nord" }, true))).toEqual({
      theme: "nord",
      lightTheme: DEFAULT_LIGHT_THEME,
      darkTheme: DEFAULT_DARK_THEME,
    });
  });

  it("reads an old mirror, and rejects junk", () => {
    expect(choiceFromBootMirror({ id: "dark", mode: "dark", vars: {} })?.theme).toBe(
      "noteside-dark",
    );
    expect(choiceFromBootMirror(null)).toBeNull();
    expect(choiceFromBootMirror({ id: 3 })).toBeNull();
    expect(choiceFromBootMirror({ id: "no-such-theme" })).toBeNull();
    // A slot that names system falls back to that slot's default.
    expect(
      choiceFromBootMirror({ id: "system", light: { id: "system" }, dark: { id: "nord" } }),
    ).toEqual({ theme: SYSTEM_THEME, lightTheme: DEFAULT_LIGHT_THEME, darkTheme: "nord" });
  });
});

describe("contrast", () => {
  it("is ~21 for black on white and 1 for identical colors", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#123456", "#123456")).toBeCloseTo(1, 5);
  });
});

describe("schemeToPalette", () => {
  it("maps the load-bearing slots onto the Noteside tokens", () => {
    const p = ramp();
    const v = schemeToPalette(p);
    expect(v["--paper"]).toBe(p.base00);
    expect(v["--paper-2"]).toBe(p.base01);
    expect(v["--paper-3"]).toBe(p.base02); // distinct steps → used directly
    expect(v["--ink"]).toBe(p.base05);
    expect(v["--ink-soft"]).toBe(p.base04);
    expect(v["--ink-faint"]).toBe(p.base03); // enough contrast → base03 kept
    expect(v["--accent"]).toBe(p.base0d);
    expect(v["--danger"]).toBe(p.base08); // base16 red
    // borders are derived (a mix), not raw slots
    expect(v["--rule"]).toContain("color-mix");
    expect(v["--rule-soft"]).toContain("color-mix");
  });

  it("synthesizes a visible hover surface when base02 ≈ base01 (collapsed ramp)", () => {
    const p = ramp();
    p.base02 = p.base01; // no step → hover would be invisible
    const v = schemeToPalette(p);
    expect(v["--paper-3"]).toContain("color-mix");
    expect(v["--paper-3"]).not.toBe(p.base02);
  });

  it("deepens near-invisible faint ink toward the body ink until it reads", () => {
    const p = ramp();
    p.base03 = p.base00; // contrast ~1 → far below the floor
    const v = schemeToPalette(p);
    const faint = v["--ink-faint"];
    expect(faint).not.toBe(p.base03);
    expect(faint).toMatch(/^#[0-9a-f]{6}$/i); // a real color, not a color-mix()
    expect(contrast(faint, p.base00)).toBeGreaterThanOrEqual(2.2);
  });

  it("moves faint ink no further than it must — the floor is a floor, not a target", () => {
    const p = ramp();
    p.base03 = p.base00;
    const faint = schemeToPalette(p)["--ink-faint"];
    // the old base04 fallback overshot (Nord landed at 9.25); a minimal blend lands
    // just past the floor and stays well short of the body ink.
    expect(contrast(faint, p.base00)).toBeLessThan(2.5);
    expect(contrast(faint, p.base00)).toBeLessThan(contrast(p.base05, p.base00));
  });

  it("passes an already-legible base03 through untouched (author fidelity)", () => {
    const p = ramp(); // base03 #606060 on #101010 ≈ 3.2, clears the floor
    expect(schemeToPalette(p)["--ink-faint"]).toBe(p.base03);
  });

  it("picks the accent-ink extreme that reads best on the accent", () => {
    const p = ramp();
    // base0d is a mid blue on a dark bg → the lightest ramp end should win
    const v = schemeToPalette(p);
    expect([p.base00, p.base07]).toContain(v["--accent-ink"]);
  });
});

describe("applyThemeVars", () => {
  function fakeEl() {
    const set: Record<string, string> = {};
    const removed: string[] = [];
    return {
      set,
      removed,
      style: {
        setProperty(n: string, val: string) {
          set[n] = val;
        },
        removeProperty(n: string) {
          removed.push(n);
          return "";
        },
      },
    };
  }

  it("clears every theme var for a builtin (styles.css renders verbatim)", () => {
    const el = fakeEl();
    const light = THEMES.find((t) => t.id === "noteside-light") as Theme;
    applyThemeVars(el, light);
    expect(Object.keys(el.set)).toHaveLength(0);
    expect(el.removed.sort()).toEqual([...THEME_VARS].sort());
  });

  it("sets exactly the mapped primitives for a base16 theme", () => {
    const el = fakeEl();
    const mocha = THEMES.find((t) => t.id === "catppuccin-mocha") as Theme;
    applyThemeVars(el, mocha);
    // it writes every one of the primitives it controls…
    expect(Object.keys(el.set).sort()).toEqual([...THEME_VARS].sort());
    expect(el.set["--paper"]).toBeDefined();
    expect(el.set["--ink"]).toBeDefined();
    expect(el.set["--accent"]).toBeDefined();
    expect(el.set["--danger"]).toBeDefined();
    // …and never touches the derived/inherited tokens, so --sel / --active-line /
    // --desk-* / --shadow recompute from the [data-theme] block off the inline primitives.
    expect(el.removed).toHaveLength(0);
    expect(el.set["--sel"]).toBeUndefined();
    expect(el.set["--desk-a"]).toBeUndefined();
    expect(el.set["--shadow"]).toBeUndefined();
  });
});

describe("readableFaint across the shipped catalog", () => {
  it("gives every bundled scheme tertiary ink that clears the floor", () => {
    for (const t of THEMES) {
      if (t.kind !== "base16") continue;
      const p = t.scheme!.palette;
      const faint = schemeToPalette(p)["--ink-faint"];
      expect(
        contrast(faint, p.base00),
        `${t.id} tertiary ink is below the legibility floor`,
      ).toBeGreaterThanOrEqual(2.2);
    }
  });

  it("never pushes tertiary ink past the body ink it derives toward", () => {
    for (const t of THEMES) {
      if (t.kind !== "base16") continue;
      const p = t.scheme!.palette;
      const faint = schemeToPalette(p)["--ink-faint"];
      expect(contrast(faint, p.base00)).toBeLessThanOrEqual(contrast(p.base05, p.base00));
    }
  });
});

// Schemes where --ink-soft lands on the body ink (base05): their body ink is
// within one SOFT_OVER_MUTE step of the lifted muted ink.
const SOFT_AT_BODY = [
  "solarized-light",
  "solarized-dark",
  "material-palenight",
  "everforest-light",
  "papercolor-light",
  "papercolor-dark",
  "selenized-light",
  "selenized-dark",
  "oxocarbon-light",
];

describe("readableMute (text-grade muted ink)", () => {
  // Schemes whose BODY ink (base05) misses 4.5:1 on base00 or base01. Muted text
  // can't beat the body text without inverting the hierarchy, so these land on
  // base05 itself. Pinned so the list can't grow silently when schemes change.
  const BODY_BELOW_AA: Record<string, number> = {
    "solarized-light": 4.39,
    "material-palenight": 3.59,
    "papercolor-light": 3.72,
  };
  const worst = (fg: string, p: Base16Palette) =>
    Math.min(contrast(fg, p.base00), contrast(fg, p.base01));

  it("reaches 4.5:1 on paper and paper-2 for every bundled scheme it can", () => {
    for (const t of THEMES) {
      if (t.kind !== "base16") continue;
      const p = t.scheme!.palette;
      const mute = schemeToPalette(p)["--ink-mute"];
      expect(mute, t.id).toMatch(/^#[0-9a-f]{6}$/i);
      if (t.id in BODY_BELOW_AA) {
        expect(mute, t.id).toBe(p.base05);
        expect(worst(p.base05, p).toFixed(2), t.id).toBe(BODY_BELOW_AA[t.id].toFixed(2));
      } else {
        expect(worst(mute, p), `${t.id} muted text`).toBeGreaterThanOrEqual(MUTE_MIN);
      }
    }
  });

  it("never passes the body ink", () => {
    for (const t of THEMES) {
      if (t.kind !== "base16") continue;
      const p = t.scheme!.palette;
      const mute = schemeToPalette(p)["--ink-mute"];
      expect(worst(mute, p)).toBeLessThanOrEqual(worst(p.base05, p) + 1e-9);
    }
  });

  it("keeps an already-readable base03 untouched", () => {
    const p = ramp();
    p.base03 = "#a0a0a0"; // about 7:1 on #202020
    expect(schemeToPalette(p)["--ink-mute"]).toBe(p.base03);
  });

  it("keeps secondary ink a step above muted ink, capped at the body ink", () => {
    const capped: string[] = [];
    for (const t of THEMES) {
      if (t.kind !== "base16") continue;
      const p = t.scheme!.palette;
      const v = schemeToPalette(p);
      const soft = worst(v["--ink-soft"], p);
      const mute = worst(v["--ink-mute"], p);
      expect(soft, `${t.id} soft vs body`).toBeLessThanOrEqual(worst(p.base05, p) + 1e-9);
      expect(soft, `${t.id} soft vs mute`).toBeGreaterThanOrEqual(mute);
      if (!(t.id in BODY_BELOW_AA)) expect(soft, t.id).toBeGreaterThanOrEqual(MUTE_MIN);
      if (v["--ink-soft"] === p.base05 && p.base04 !== p.base05) capped.push(t.id);
      else expect(soft, `${t.id} soft step`).toBeGreaterThanOrEqual(mute * SOFT_OVER_MUTE);
    }
    // Schemes whose body ink sits too close to the lifted muted ink for a full
    // step: secondary text lands on the body ink. Pinned so it can't grow silently.
    expect(capped).toEqual(SOFT_AT_BODY);
  });

  it("measures against paper-2 too, not just paper", () => {
    const p = ramp();
    p.base01 = "#3a3a3a"; // a lighter sidebar surface lowers the contrast there
    const mute = schemeToPalette(p)["--ink-mute"];
    expect(contrast(mute, p.base01)).toBeGreaterThanOrEqual(MUTE_MIN);
  });
});

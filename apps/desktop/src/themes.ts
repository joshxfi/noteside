// themes.ts — the theme registry + the base16 → design-token mapping. Pure and
// framework-free (node-testable): no React, no CodeMirror, no DOM beyond a tiny
// style-target interface.
//
// Two kinds of theme:
//  - "builtin"  — Noteside's own light/dark. Applies NO overrides; the app renders
//    from the [data-theme] blocks in styles.css verbatim (zero-regression path).
//  - "base16"   — a curated tinted-theming scheme (src/bundled-schemes.json). Its 16
//    slots are mapped onto Noteside's ~12 primitive CSS custom properties; the
//    color-mix-derived tokens (--sel/--active-line/--desk-*) then recompute from
//    those inline primitives, so the whole app + editor re-skin with no remount.
//
// Community/user theme files (a ~/.noteside/themes dir scanned in Rust) are a
// deferred v2 — the loader will produce the same Base16Scheme shape and reuse
// schemeToPalette, so nothing here needs to change.
import BUNDLED from "./bundled-schemes.json";

/** A base16 palette: base00-07 = a bg→fg ramp, base08-0F = accent/syntax colors. */
export interface Base16Palette {
  base00: string;
  base01: string;
  base02: string;
  base03: string;
  base04: string;
  base05: string;
  base06: string;
  base07: string;
  base08: string;
  base09: string;
  base0a: string;
  base0b: string;
  base0c: string;
  base0d: string;
  base0e: string;
  base0f: string;
}

export interface Base16Scheme {
  id: string;
  name: string;
  author: string;
  variant: "light" | "dark";
  palette: Base16Palette;
}

export interface Theme {
  /** Stable id — the `set theme = <id>` value in ~/.notesiderc. */
  id: string;
  label: string;
  /** Drives the `data-theme` attribute (and thus the color-mix derivations). */
  mode: "light" | "dark";
  kind: "builtin" | "base16";
  /** Present iff kind === "base16". */
  scheme?: Base16Scheme;
  /** Picker swatch: [background, body ink, accent]. */
  preview: [string, string, string];
}

// ── color math (sRGB relative luminance + WCAG contrast) ─────────────────
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function relLuminance(hex: string): number {
  const chan = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}
/** Gamma-space perceived lightness (0..1) — a better "are these two surfaces
 *  visually distinct" proxy than linear luminance, which collapses toward 0 for
 *  dark colors and would flag distinct dark surfaces as identical. */
function lightness(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
/** WCAG contrast ratio (1..21). */
export function contrast(a: string, b: string): number {
  const la = relLuminance(a),
    lb = relLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** A perceptual mix, emitted as a CSS value so the browser does the blend. */
const mix = (a: string, b: string, pct: number) => `color-mix(in oklab, ${a}, ${b} ${pct}%)`;

// ── the mapping (the crux) ───────────────────────────────────────────────
/** Every design token a theme may control. applyThemeVars sets or clears each. */
export const THEME_VARS = [
  "--paper",
  "--paper-2",
  "--paper-3",
  "--ink",
  "--ink-soft",
  "--ink-faint",
  "--ink-mute",
  "--rule",
  "--rule-soft",
  "--accent",
  "--accent-ink",
  "--danger",
  // Deliberately NOT set for base16: --sel/--active-line/--desk-a/--desk-b derive
  // from --paper/--accent in the [data-theme] blocks; --shadow/--win-border inherit
  // the mode default; --accent-base is a builtins-only input to the block's --accent
  // definition, which the inline --accent above already shadows.
] as const;

// Guard thresholds. base16 schemes are authored for SYNTAX, not UI, so a couple of
// slots need safety nets. These are not "pathological schemes only" rules — both
// fire on the curated set by design: HOVER_FLAT on Nord/One Dark/Rosé Pine, and
// FAINT_MIN on 19 of 51. Fidelity is preserved where it costs nothing (a slot that
// already reads is passed through untouched) and traded only where the raw slot
// would be unusable as interface text.
const HOVER_FLAT = 0.04; // gamma-lightness gap (~10/255) below which base02≈base01
/** Contrast floor for --ink-faint, which now draws only glyphs and decoration
 *  (chevrons, the grip, scrollbars); text moved to --ink-mute (MUTE_MIN below).
 *  base03 is a syntax COMMENT color — authored to recede inside a code buffer,
 *  not to carry UI text — and on a third of the curated set it all but disappears
 *  against base00 (Flexoki Light 1.55, Nord Light 1.61, Catppuccin Latte 1.61).
 *  Sits just under the catalog median (2.47), so it lifts only the faintest schemes
 *  and leaves the majority's authored color untouched. */
const FAINT_MIN = 2.2;
/** WCAG AA for body-size text. --ink-mute carries the quietest real TEXT (note
 *  metadata, hints, placeholders, the status bar), so it must clear this on both
 *  surfaces that text sits on: --paper (base00) and --paper-2 (base01, the
 *  sidebar and status bar). Fires on 47 of the 51 curated schemes. */
export const MUTE_MIN = 4.5;

const rgbToHex = (c: number[]): string =>
  "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** sRGB interpolation from `a` to `b` at `t` (0..1), as a hex string. */
function blend(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex([ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t]);
}

/**
 * Tertiary ink that is actually legible. Returns base03 untouched when it already
 * clears FAINT_MIN against the paper; otherwise deepens it TOWARD the body ink by
 * the smallest blend that does, which keeps the author's hue and moves the value as
 * little as possible (≤25% across the curated set).
 *
 * Deriving beats the old "fall back to base04" rule, which was blunt in both
 * directions: on Catppuccin it barely moved (1.72 → 2.23) while on Nord it overshot
 * to 9.25 — brighter than several themes' BODY text, which is not what a faint token
 * is for. A scheme whose base05 itself misses the floor simply lands on base05.
 */
export function readableFaint(base03: string, base05: string, paper: string): string {
  return deepenUntil(base03, base05, [paper], FAINT_MIN);
}

/**
 * Text-grade muted ink: base03 deepened toward base05 by the smallest blend that
 * reaches MUTE_MIN against BOTH paper and paper-2. Capped at base05. A scheme
 * whose body ink itself misses 4.5:1 lands on base05, never past it: going
 * further would make the quietest text louder than the body text.
 */
export function readableMute(
  base03: string,
  base05: string,
  paper: string,
  paper2: string,
): string {
  return deepenUntil(base03, base05, [paper, paper2], MUTE_MIN);
}

/**
 * Secondary ink (folder headers, the window title, quotes, settings controls,
 * dialog text): base04, deepened toward base05 until it reads SOFT_OVER_MUTE
 * times as strongly as the muted ink, capped at base05. Without it, lifting
 * --ink-mute left 30 of 51 schemes with secondary text FAINTER than their
 * timestamps.
 */
export function readableSoft(
  base04: string,
  base05: string,
  mute: string,
  paper: string,
  paper2: string,
): string {
  const surfaces = [paper, paper2];
  const floor = Math.max(MUTE_MIN, minContrast(mute, surfaces)) * SOFT_OVER_MUTE;
  return deepenUntil(base04, base05, surfaces, floor);
}
/** The builtins' --ink-soft reads about 1.16 times the contrast of --ink-mute
 *  (6.31 vs 5.42 on light paper); base16 secondary ink keeps that step. */
export const SOFT_OVER_MUTE = 1.15;

/** The worst contrast of `fg` across `surfaces`. */
const minContrast = (fg: string, surfaces: string[]): number =>
  Math.min(...surfaces.map((bg) => contrast(fg, bg)));

/** `from` blended toward `toward` by the smallest step that clears `floor` on
 *  every surface (bisection over the rounded hex, so the result is exact). */
function deepenUntil(from: string, toward: string, surfaces: string[], floor: number): string {
  if (minContrast(from, surfaces) >= floor) return from;
  if (minContrast(toward, surfaces) < floor) return toward;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 24; i++) {
    const midpoint = (lo + hi) / 2;
    if (minContrast(blend(from, toward, midpoint), surfaces) >= floor) hi = midpoint;
    else lo = midpoint;
  }
  return blend(from, toward, hi);
}

/**
 * Map a base16 palette onto Noteside's primitive design tokens. Returns hex/CSS
 * values keyed by CSS custom property. Borders are derived (base00→base05 mix)
 * for robustness; surfaces/ink use the ramp slots directly with two guards.
 */
export function schemeToPalette(p: Base16Palette): Record<string, string> {
  const paper = p.base00;
  const paper2 = p.base01;
  // Hover surface: base02, unless it's indistinguishable from base01 — then nudge
  // toward the foreground so hover is always visible.
  const paper3 =
    Math.abs(lightness(p.base02) - lightness(p.base01)) < HOVER_FLAT
      ? mix(p.base01, p.base05, 10)
      : p.base02;

  const ink = p.base05;
  // Faint ink = comments (base03), deepened toward the body ink when it would be
  // too pale to read as UI text (see readableFaint).
  const inkFaint = readableFaint(p.base03, p.base05, p.base00);
  // Muted TEXT: the same comment slot, deepened further until it reads as text.
  const inkMute = readableMute(p.base03, p.base05, p.base00, p.base01);
  // Secondary text: base04, kept at least as strong as the muted text.
  const inkSoft = readableSoft(p.base04, p.base05, inkMute, p.base00, p.base01);

  // Borders derived as faint ink-tinted paper — robust in both polarities and
  // visible even when the surface ramp is flat.
  const rule = mix(p.base00, p.base05, 15);
  const ruleSoft = mix(p.base00, p.base05, 8);

  const accent = p.base0d; // base16 convention: blue = functions/links/accent
  // Glyph placed ON the accent (block-cursor char, mode bar): pick the ramp
  // extreme that reads best on it.
  const accentInk =
    contrast(p.base00, p.base0d) >= contrast(p.base07, p.base0d) ? p.base00 : p.base07;

  return {
    "--paper": paper,
    "--paper-2": paper2,
    "--paper-3": paper3,
    "--ink": ink,
    "--ink-soft": inkSoft,
    "--ink-faint": inkFaint,
    "--ink-mute": inkMute,
    "--rule": rule,
    "--rule-soft": ruleSoft,
    "--accent": accent,
    "--accent-ink": accentInk,
    "--danger": p.base08, // base16 red
  };
}

/** The 3-stripe swatch (bg · ink · accent) both pickers render for a theme. */
export const previewGradient = (t: Theme): string =>
  `linear-gradient(90deg, ${t.preview[0]} 0 34%, ${t.preview[1]} 34% 67%, ${t.preview[2]} 67% 100%)`;

/** The CSS-var overrides a theme applies. Empty for builtin (use styles.css). */
export function resolveThemeVars(theme: Theme): Record<string, string> {
  if (theme.kind !== "base16" || !theme.scheme) return {};
  return schemeToPalette(theme.scheme.palette);
}

interface StyleTarget {
  style: {
    setProperty(name: string, value: string): void;
    removeProperty(name: string): unknown;
  };
}

/**
 * Write a theme's primitives onto an element's inline style (which outranks the
 * [data-theme] block), clearing any var the theme doesn't set so the block's
 * value / color-mix derivation takes over. Setting data-theme is the caller's job.
 */
export function applyThemeVars(el: StyleTarget, theme: Theme): void {
  const vars = resolveThemeVars(theme);
  for (const name of THEME_VARS) {
    const v = vars[name];
    if (v) el.style.setProperty(name, v);
    else el.style.removeProperty(name);
  }
}

// ── the registry ─────────────────────────────────────────────────────────
// The builtin previews transcribe --paper/--ink/--accent from the [data-theme]
// blocks in styles.css (the visual source of truth) — keep them in sync when
// retuning the Noteside palette there.
const BUILTIN: Theme[] = [
  {
    id: "noteside-light",
    label: "Noteside Light",
    mode: "light",
    kind: "builtin",
    preview: ["oklch(0.971 0.011 79)", "oklch(0.315 0.022 53)", "oklch(0.565 0.095 350)"],
  },
  {
    id: "noteside-dark",
    label: "Noteside Dark",
    mode: "dark",
    kind: "builtin",
    preview: ["oklch(0.232 0.012 58)", "oklch(0.892 0.016 78)", "oklch(0.66 0.09 350)"],
  },
];

const BASE16_THEMES: Theme[] = (BUNDLED as Base16Scheme[]).map((s) => ({
  id: s.id,
  label: s.name,
  mode: s.variant,
  kind: "base16" as const,
  scheme: s,
  preview: [s.palette.base00, s.palette.base05, s.palette.base0d],
}));

/** All selectable themes, in picker order (Noteside first, then the curated set). */
export const THEMES: Theme[] = [...BUILTIN, ...BASE16_THEMES];

// Old configs said `set theme = light|dark`; keep those working as the builtins.
const ALIASES: Record<string, string> = {
  light: "noteside-light",
  dark: "noteside-dark",
};

/** The canonical CONCRETE theme id for a value (id / alias / label), or null if
 *  unknown. Never "system": a light-theme or dark-theme slot needs a real theme. */
export function resolveConcreteThemeId(val: string): string | null {
  const n = val.trim().toLowerCase().replace(/\s+/g, "-");
  if (ALIASES[n]) return ALIASES[n];
  if (THEMES.some((t) => t.id === n)) return n;
  const byLabel = THEMES.find((t) => t.label.toLowerCase().replace(/\s+/g, "-") === n);
  return byLabel ? byLabel.id : null;
}

/** The canonical value for `set theme = …`: a concrete theme id, or
 *  SYSTEM_THEME for "system" (and its "auto" spelling). Null if unknown. */
export function resolveThemeId(val: string): string | null {
  const n = val.trim().toLowerCase();
  if (n === SYSTEM_THEME || n === "auto") return SYSTEM_THEME;
  return resolveConcreteThemeId(val);
}

/** Look up a concrete theme by id (resolving aliases); falls back to the default
 *  light theme. It does not resolve "system": use effectiveTheme for a config. */
export function themeById(id: string): Theme {
  const resolved = ALIASES[id] ?? id;
  return THEMES.find((t) => t.id === resolved) ?? THEMES[0];
}

/** The default theme id (today's Noteside light look). */
export const DEFAULT_THEME = "noteside-light";

/** `set theme = system` follows the OS light or dark setting
 *  (prefers-color-scheme), painting `lightTheme` or `darkTheme`. */
export const SYSTEM_THEME = "system";
export const DEFAULT_LIGHT_THEME = "noteside-light";
export const DEFAULT_DARK_THEME = "noteside-dark";

/** The theme fields of a Config. */
export interface ThemeChoice {
  theme: string;
  lightTheme: string;
  darkTheme: string;
}

/** The concrete theme a config paints with. `prefersDark` is the OS setting,
 *  which matters only when the config follows the system. */
export function effectiveTheme(c: ThemeChoice, prefersDark: boolean): Theme {
  if (c.theme !== SYSTEM_THEME) return themeById(c.theme);
  return themeById(prefersDark ? c.darkTheme : c.lightTheme);
}

// ── the boot mirror ──────────────────────────────────────────────────────
// localStorage["noteside:boot-theme"]: what index.html's head script paints
// before the config store loads. A system config carries both slots' paint, and
// the head script picks one by prefers-color-scheme; the top-level mode/vars are
// the paint at write time, for a webview without matchMedia.
export interface BootPaint {
  id: string;
  mode: "light" | "dark";
  vars: Record<string, string>;
}
export interface BootMirror extends BootPaint {
  light?: BootPaint;
  dark?: BootPaint;
}

const bootPaint = (t: Theme): BootPaint => ({ id: t.id, mode: t.mode, vars: resolveThemeVars(t) });

export function bootMirror(c: ThemeChoice, prefersDark: boolean): BootMirror {
  const now = bootPaint(effectiveTheme(c, prefersDark));
  if (c.theme !== SYSTEM_THEME) return now;
  return {
    ...now,
    id: SYSTEM_THEME,
    light: bootPaint(themeById(c.lightTheme)),
    dark: bootPaint(themeById(c.darkTheme)),
  };
}

/** The theme choice a stored mirror records, or null if it holds none. */
export function choiceFromBootMirror(raw: unknown): ThemeChoice | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as { id?: unknown; light?: { id?: unknown }; dark?: { id?: unknown } };
  const theme = typeof m.id === "string" ? resolveThemeId(m.id) : null;
  if (!theme) return null;
  const slot = (p: { id?: unknown } | undefined, fallback: string) =>
    (typeof p?.id === "string" && resolveConcreteThemeId(p.id)) || fallback;
  return {
    theme,
    lightTheme: slot(m.light, DEFAULT_LIGHT_THEME),
    darkTheme: slot(m.dark, DEFAULT_DARK_THEME),
  };
}

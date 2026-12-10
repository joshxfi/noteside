// theme-picker.tsx — the theme switcher. Opened with <Space>t, :theme, or
// :theme. Two columns (dark · light) under a "System" row that follows the OS
// setting. It LIVE-PREVIEWS the highlighted theme by applying its tokens straight
// to <html> (Enter commits, Esc reverts), and opens on the CURRENT theme. Reuses
// the finder (fnd-*) row styling.
//
// With `slot`, it picks the theme `system` uses for one OS mode: only that
// column, no System row (Settings opens it this way).
import { useEffect, useRef, useState } from "react";
import {
  applyThemeVars,
  effectiveTheme,
  previewGradient,
  SYSTEM_THEME,
  type Theme,
  type ThemeChoice,
  THEMES,
  themeById,
} from "../themes";
import { clampStep, listStep, pointerMoved, scrollRowIntoView, subseq } from "./list-nav";

type Col = "dark" | "light";
export type ThemeSlot = Col;
/** The highlighted row's column: one of the two lists, or the System row. */
type Sel = Col | "system";

const SYSTEM_LABEL = "System";

// Apply a theme's look to the document immediately (bypasses React — the app's
// config effect only runs on a committed cfg change, so this is the preview path).
function previewTheme(theme: Theme): void {
  const r = document.documentElement;
  r.setAttribute("data-theme", theme.mode);
  applyThemeVars(r, theme);
}

const filterCol = (mode: Col, q: string) =>
  THEMES.filter((t) => t.mode === mode && subseq(q, t.label));

/** The split swatch for the System row: the light slot's chip over the dark one's. */
export const systemGradient = (light: Theme, dark: Theme): string =>
  `linear-gradient(135deg, ${light.preview[0]} 0 50%, ${dark.preview[0]} 50% 100%)`;

export function ThemePicker({
  choice,
  prefersDark,
  slot,
  onCommit,
  onClose,
}: {
  /** The committed theme fields; the picker opens on them and reverts to them. */
  choice: ThemeChoice;
  /** The OS setting, for previewing System. */
  prefersDark: boolean;
  /** Pick the theme System uses for this OS mode instead of the theme itself. */
  slot?: ThemeSlot;
  onCommit: (id: string) => void;
  onClose: () => void;
}) {
  const following = choice.theme === SYSTEM_THEME;
  // Normalize once: upgraded configs may still hold a pre-themes alias ("dark"),
  // which themeById resolves but a raw id comparison would miss.
  const currentTheme = slot
    ? themeById(slot === "dark" ? choice.darkTheme : choice.lightTheme)
    : effectiveTheme(choice, prefersDark);
  const currentId = slot || !following ? currentTheme.id : SYSTEM_THEME;
  const showSystem = (q: string) => !slot && subseq(q, SYSTEM_LABEL.toLowerCase());
  const [query, setQuery] = useState("");
  // Open on the current theme: its column, and its index within that column.
  const [col, setCol] = useState<Sel>(slot ?? (following ? "system" : currentTheme.mode));
  // A slot may hold a theme of the other mode (`set light-theme = dracula`);
  // then it isn't in the slot's column and the picker opens on the top row.
  const [idx, setIdx] = useState(() =>
    Math.max(
      0,
      THEMES.filter((t) => t.mode === (slot ?? currentTheme.mode)).findIndex(
        (t) => t.id === currentTheme.id,
      ),
    ),
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const darkRef = useRef<HTMLDivElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);
  // Pointer-driven highlight must not auto-scroll (see finder.tsx: scrolling
  // under a stationary cursor re-fires the hover — a feedback loop).
  const selByPointer = useRef(false);
  const moved = useRef(pointerMoved());

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Restore the committed look on unmount. Always, even after a commit: the
  // app's theme effect re-applies a changed config in the same commit, and a
  // commit that changed nothing (or a slot the OS isn't showing) must not leave
  // the preview painted.
  const revertTo = useRef(effectiveTheme(choice, prefersDark));
  useEffect(() => {
    revertTo.current = effectiveTheme(choice, prefersDark);
  }, [choice, prefersDark]);
  useEffect(() => () => previewTheme(revertTo.current), []);

  const q = query.trim().toLowerCase();
  const dark = !slot || slot === "dark" ? filterCol("dark", q) : [];
  const light = !slot || slot === "light" ? filterCol("light", q) : [];
  const system = showSystem(q);
  const list = col === "dark" ? dark : col === "light" ? light : [];
  const clampedIdx = Math.min(idx, Math.max(0, list.length - 1));
  const selected: Theme | typeof SYSTEM_THEME | undefined =
    col === "system" ? (system ? SYSTEM_THEME : undefined) : list[clampedIdx];

  // Filter changes reset the highlight to the first match, preferring a column
  // that still has results. Event-driven (not an effect) so the initial
  // open-on-current-theme selection is never clobbered.
  const onQueryChange = (value: string) => {
    setQuery(value);
    const nq = value.trim().toLowerCase();
    if (nq === q) return;
    const lens: Record<Col, number> = {
      dark: !slot || slot === "dark" ? filterCol("dark", nq).length : 0,
      light: !slot || slot === "light" ? filterCol("light", nq).length : 0,
    };
    selByPointer.current = false;
    setIdx(0);
    setCol((c) => {
      if (c !== "system" && lens[c] > 0) return c;
      if (showSystem(nq)) return "system";
      if (lens.dark) return "dark";
      if (lens.light) return "light";
      return c;
    });
  };

  // Live-preview the highlighted theme (THEMES entries are stable references, so
  // this only fires when the highlighted theme actually changes).
  // System previews the slot the OS is showing (also a stable THEMES entry).
  const shown =
    selected === SYSTEM_THEME
      ? effectiveTheme({ ...choice, theme: SYSTEM_THEME }, prefersDark)
      : selected;
  useEffect(() => {
    if (shown) previewTheme(shown);
  }, [shown]);

  // Keep the highlighted row scrolled into view within its column (keyboard only).
  useEffect(() => {
    if (!selByPointer.current && col !== "system")
      scrollRowIntoView((col === "dark" ? darkRef : lightRef).current, clampedIdx);
  }, [col, clampedIdx]);

  const hoverSel = (name: Sel, i: number, e: { clientX: number; clientY: number }) => {
    if (col === name && (name === "system" || clampedIdx === i)) return;
    if (!moved.current(e)) return; // synthetic hover under a stationary cursor
    selByPointer.current = true;
    setCol(name);
    setIdx(i);
  };

  const commit = (t: Theme | typeof SYSTEM_THEME | undefined) => {
    if (!t) return;
    onCommit(t === SYSTEM_THEME ? SYSTEM_THEME : t.id);
    onClose();
  };

  const lenOf = (c: Col) => (c === "dark" ? dark : light).length;
  const switchCol = (next: Col) => {
    if (lenOf(next) === 0) return; // don't move to an empty column
    setCol(next);
    setIdx((i) => (col === "system" ? 0 : Math.max(0, Math.min(i, lenOf(next) - 1))));
  };
  // The column ↓ enters from the System row: the one the OS is showing now.
  const below: Col = lenOf(prefersDark ? "dark" : "light")
    ? prefersDark
      ? "dark"
      : "light"
    : lenOf("dark")
      ? "dark"
      : "light";

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return; // IME composition owns Enter/arrows
    selByPointer.current = false;
    const step = listStep(e); // Tab stays the column switch below
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (step !== null) {
      e.preventDefault();
      if (col === "system") {
        if (step > 0) switchCol(below);
      } else if (step < 0 && clampedIdx === 0 && system) {
        setCol("system"); // ↑ off the top of a column lands on System
      } else {
        setIdx((i) => clampStep(i, step, list.length));
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (!slot && col !== "dark") switchCol("dark");
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      if (!slot && col !== "light") switchCol("light");
    } else if (e.key === "Tab") {
      e.preventDefault();
      if (!slot) switchCol(col === "dark" ? "light" : "dark");
    } else if (e.key === "Enter") {
      e.preventDefault();
      commit(selected);
    }
  };

  const renderCol = (items: Theme[], name: Col) => (
    <div className="thm-col">
      <div className="thm-colhead">{name}</div>
      <div
        className="thm-collist"
        ref={name === "dark" ? darkRef : lightRef}
        id={`thm-${name}-listbox`}
        role="listbox"
        aria-label={`${name} themes`}
      >
        {items.length === 0 ? (
          <div className="fnd-empty">no matches</div>
        ) : (
          items.map((t, i) => (
            <div
              key={t.id}
              id={`thm-${name}-opt-${i}`}
              role="option"
              aria-selected={name === col && i === clampedIdx}
              className={
                "fnd-row thm-row" +
                (name === col && i === clampedIdx ? " is-sel" : "") +
                (t.id === currentId ? " is-current" : "")
              }
              onMouseEnter={(e) => hoverSel(name, i, e)}
              onMouseMove={(e) => hoverSel(name, i, e)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commit(t)}
            >
              <span
                className="thm-chip"
                aria-hidden="true"
                style={{ background: previewGradient(t) }}
              />
              <span className="fnd-name">{t.label}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const lightSlot = themeById(choice.lightTheme);
  const darkSlot = themeById(choice.darkTheme);
  const count = dark.length + light.length + (system ? 1 : 0);
  const activeId =
    col === "system"
      ? system
        ? "thm-system-opt"
        : undefined
      : selected
        ? `thm-${col}-opt-${clampedIdx}`
        : undefined;
  return (
    <div className="fnd-scrim" onMouseDown={onClose}>
      <div
        className="fnd-panel"
        role="dialog"
        aria-modal="true"
        aria-label={slot ? `Choose the ${slot} theme` : "Change theme"}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="fnd-head">
          <span className="fnd-promptchar">{slot ? `${slot} theme ›` : "theme ›"}</span>
          <input
            ref={inputRef}
            className="fnd-input"
            value={query}
            spellCheck={false}
            role="combobox"
            aria-controls={
              slot ? `thm-${slot}-listbox` : "thm-system-listbox thm-dark-listbox thm-light-listbox"
            }
            aria-expanded={count > 0}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder="preview a theme…"
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button
            type="button"
            className="fnd-x"
            tabIndex={-1}
            aria-label="close"
            title="cancel (Esc)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {system && (
          <div
            className="thm-system"
            id="thm-system-listbox"
            role="listbox"
            aria-label="Follow the system setting"
          >
            <div
              id="thm-system-opt"
              role="option"
              aria-selected={col === "system"}
              className={
                "fnd-row thm-row" +
                (col === "system" ? " is-sel" : "") +
                (currentId === SYSTEM_THEME ? " is-current" : "")
              }
              onMouseEnter={(e) => hoverSel("system", 0, e)}
              onMouseMove={(e) => hoverSel("system", 0, e)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commit(SYSTEM_THEME)}
            >
              <span
                className="thm-chip"
                aria-hidden="true"
                style={{ background: systemGradient(lightSlot, darkSlot) }}
              />
              <span className="fnd-name">{SYSTEM_LABEL}</span>
              <span className="thm-pair">
                {lightSlot.label} · {darkSlot.label}
              </span>
            </div>
          </div>
        )}

        <div className="thm-cols">
          {(!slot || slot === "dark") && renderCol(dark, "dark")}
          {(!slot || slot === "light") && renderCol(light, "light")}
        </div>

        <div className="fnd-foot">
          <span className="fnd-hint">
            <b>↑↓</b> move
            {slot ? (
              ""
            ) : (
              <>
                {" "}
                · <b>←→</b> column
              </>
            )}{" "}
            · <b>↵</b> apply · <b>Esc</b> cancel
          </span>
          <span className="fnd-count">
            {count} {count === 1 ? "theme" : "themes"}
          </span>
        </div>
      </div>
    </div>
  );
}

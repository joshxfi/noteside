// theme-picker.tsx — the theme switcher. Opened with <Space>t, :theme, or
// :theme. Two columns (dark · light), LIVE-PREVIEWS the highlighted theme by
// applying its tokens straight to <html> (Enter commits, Esc reverts), and opens
// on the CURRENT theme. Reuses the finder (fnd-*) row styling.
import { useEffect, useRef, useState } from "react";
import { applyThemeVars, previewGradient, type Theme, THEMES, themeById } from "../themes";
import { clampStep, listStep, pointerMoved, scrollRowIntoView, subseq } from "./list-nav";

type Col = "dark" | "light";

// Apply a theme's look to the document immediately (bypasses React — the app's
// config effect only runs on a committed cfg change, so this is the preview path).
function previewTheme(theme: Theme): void {
  const r = document.documentElement;
  r.setAttribute("data-theme", theme.mode);
  applyThemeVars(r, theme);
}

const filterCol = (mode: Col, q: string) =>
  THEMES.filter((t) => t.mode === mode && subseq(q, t.label));

export function ThemePicker({
  current,
  onCommit,
  onClose,
}: {
  current: string;
  onCommit: (id: string) => void;
  onClose: () => void;
}) {
  // Normalize once: upgraded configs may still hold a pre-themes alias ("dark"),
  // which themeById resolves but a raw id comparison would miss.
  const currentTheme = themeById(current);
  const currentId = currentTheme.id;
  const [query, setQuery] = useState("");
  // Open on the current theme: its column, and its index within that column.
  const [col, setCol] = useState<Col>(currentTheme.mode);
  const [idx, setIdx] = useState(() =>
    Math.max(
      0,
      THEMES.filter((t) => t.mode === currentTheme.mode).findIndex((t) => t.id === currentId),
    ),
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const darkRef = useRef<HTMLDivElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);
  const committed = useRef(false);
  // Pointer-driven highlight must not auto-scroll (see finder.tsx: scrolling
  // under a stationary cursor re-fires the hover — a feedback loop).
  const selByPointer = useRef(false);
  const moved = useRef(pointerMoved());

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Revert the live preview on unmount unless a choice was committed.
  useEffect(
    () => () => {
      if (!committed.current) previewTheme(themeById(current));
    },
    [current],
  );

  const q = query.trim().toLowerCase();
  const dark = filterCol("dark", q);
  const light = filterCol("light", q);
  const list = col === "dark" ? dark : light;
  const clampedIdx = Math.min(idx, Math.max(0, list.length - 1));
  const selected = list[clampedIdx];

  // Filter changes reset the highlight to the first match, preferring a column
  // that still has results. Event-driven (not an effect) so the initial
  // open-on-current-theme selection is never clobbered.
  const onQueryChange = (value: string) => {
    setQuery(value);
    const nq = value.trim().toLowerCase();
    if (nq === q) return;
    const darkLen = filterCol("dark", nq).length;
    const lightLen = filterCol("light", nq).length;
    selByPointer.current = false;
    setIdx(0);
    setCol((c) => ((c === "dark" ? darkLen : lightLen) > 0 ? c : darkLen ? "dark" : "light"));
  };

  // Live-preview the highlighted theme (THEMES entries are stable references, so
  // this only fires when the highlighted theme actually changes).
  useEffect(() => {
    if (selected) previewTheme(selected);
  }, [selected]);

  // Keep the highlighted row scrolled into view within its column (keyboard only).
  useEffect(() => {
    if (!selByPointer.current)
      scrollRowIntoView((col === "dark" ? darkRef : lightRef).current, clampedIdx);
  }, [col, clampedIdx]);

  const hoverSel = (name: Col, i: number, e: { clientX: number; clientY: number }) => {
    if (col === name && clampedIdx === i) return;
    if (!moved.current(e)) return; // synthetic hover under a stationary cursor
    selByPointer.current = true;
    setCol(name);
    setIdx(i);
  };

  const commit = (t: Theme | undefined) => {
    if (!t) return;
    committed.current = true;
    onCommit(t.id);
    onClose();
  };

  const switchCol = (next: Col) => {
    const len = (next === "dark" ? dark : light).length;
    if (len === 0) return; // don't move to an empty column
    setCol(next);
    setIdx((i) => Math.max(0, Math.min(i, len - 1)));
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return; // IME composition owns Enter/arrows
    selByPointer.current = false;
    const step = listStep(e); // Tab stays the column switch below
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (step !== null) {
      e.preventDefault();
      setIdx((i) => clampStep(i, step, list.length));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      switchCol("dark");
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      switchCol("light");
    } else if (e.key === "Tab") {
      e.preventDefault();
      switchCol(col === "dark" ? "light" : "dark");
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

  const count = dark.length + light.length;
  return (
    <div className="fnd-scrim" onMouseDown={onClose}>
      <div
        className="fnd-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Change theme"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="fnd-head">
          <span className="fnd-promptchar">theme ›</span>
          <input
            ref={inputRef}
            className="fnd-input"
            value={query}
            spellCheck={false}
            role="combobox"
            aria-controls="thm-dark-listbox thm-light-listbox"
            aria-expanded={count > 0}
            aria-autocomplete="list"
            aria-activedescendant={selected ? `thm-${col}-opt-${clampedIdx}` : undefined}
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

        <div className="thm-cols">
          {renderCol(dark, "dark")}
          {renderCol(light, "light")}
        </div>

        <div className="fnd-foot">
          <span className="fnd-hint">
            <b>↑↓</b> move · <b>←→</b> column · <b>↵</b> apply · <b>Esc</b> cancel
          </span>
          <span className="fnd-count">
            {count} {count === 1 ? "theme" : "themes"}
          </span>
        </div>
      </div>
    </div>
  );
}

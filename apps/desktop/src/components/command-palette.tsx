// Leader command palette (which-key style). Opened with <Space> in normal mode
// (or :palette). Press a command's key chord to run it; destructive actions ask
// for confirmation. Esc closes.
import { useEffect, useRef, useState } from "react";
import { trapTab } from "./list-nav";

export interface PaletteAction {
  key: string;
  label: string;
  hint?: string;
  danger?: boolean;
  run: () => void;
}

export function CommandPalette({
  actions,
  onClose,
}: {
  actions: PaletteAction[];
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState<PaletteAction | null>(null);

  // The panel owns the keyboard on open, and again whenever the view swaps:
  // the row or button that held focus unmounts with the old view, and focus on
  // <body> would leave the palette deaf to y/n/Esc.
  useEffect(() => {
    panelRef.current?.focus();
  }, [confirm]);

  const choose = (a: PaletteAction) => {
    if (a.danger) setConfirm(a);
    else {
      a.run();
      onClose();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Tab walks the rows (or Yes/No) and wraps, never out of the palette.
    if (trapTab(e, panelRef.current)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (confirm) setConfirm(null);
      else onClose();
      return;
    }
    // Enter on a focused button is that button's own click.
    if (e.key === "Enter" && e.target !== e.currentTarget) return;
    if (confirm) {
      if (e.key === "y" || e.key === "Enter") {
        e.preventDefault();
        confirm.run();
        onClose();
      } else if (e.key === "n") {
        e.preventDefault();
        setConfirm(null);
      }
      return;
    }
    const a = actions.find((x) => x.key === e.key);
    if (a) {
      e.preventDefault();
      choose(a);
    }
  };

  return (
    <div className="pal-scrim" onMouseDown={onClose}>
      <div
        className="pal-panel"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Leader menu"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="pal-head">
          <span className="pal-leader">␣</span>
          {confirm ? "Confirm" : "Commands"}
        </div>
        {confirm ? (
          <div className="pal-confirm">
            <span>{confirm.label}?</span>
            {/* mousedown-preventDefault keeps focus on the panel so y/n/Esc keep working */}
            <span className="cfm-actions">
              <button
                type="button"
                className="cfm-btn danger"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  confirm.run();
                  onClose();
                }}
              >
                Yes <kbd>y</kbd>
              </button>
              <button
                type="button"
                className="cfm-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setConfirm(null)}
              >
                No <kbd>n</kbd>
              </button>
            </span>
          </div>
        ) : (
          <div className="pal-list">
            {actions.map((a) => (
              <button
                key={a.key}
                type="button"
                className={"pal-row" + (a.danger ? " danger" : "")}
                onClick={() => choose(a)}
              >
                <kbd className="pal-key">{a.key === " " ? "␣" : a.key}</kbd>
                <span className="pal-label">{a.label}</span>
                {a.hint && <span className="pal-hint">{a.hint}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="pal-foot">
          <span>
            <b>key</b> run
          </span>
          <span>
            <b>Esc</b> close
          </span>
        </div>
      </div>
    </div>
  );
}

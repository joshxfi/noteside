// prompt-dialog.tsx — a themed single-input modal (used to rename a note). Shares
// the ConfirmDialog scrim/panel styles; keyboard-ready: the input auto-focuses
// (text pre-selected), Enter submits a non-empty value, Esc cancels, and Tab
// cycles through the input and the two buttons without leaving the dialog.
import { useEffect, useRef, useState } from "react";
import { trapTab } from "./list-nav";

export function PromptDialog({
  title,
  message,
  initialValue,
  placeholder,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  /** One line under the title saying what the value does. */
  message?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue ?? "");
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select(); // rename over the current title in one keystroke
    }
  }, []);

  const submit = () => {
    const v = value.trim();
    if (v) onConfirm(v);
  };

  // Enter submits from the input only; on a focused button it runs that button.
  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // The Enter that commits an IME composition must not submit a half-typed
    // value (a rename writes files) — composition owns Enter/arrows.
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  // Esc and Tab belong to the whole panel, so they keep working after Tab has
  // moved focus onto a button.
  const onPanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (trapTab(e, panelRef.current)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div className="cfm-scrim" onMouseDown={onCancel}>
      <div
        ref={panelRef}
        className="cfm-panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={onPanelKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="cfm-title">{title}</div>
        {message && <div className="cfm-msg">{message}</div>}
        <input
          ref={inputRef}
          className="cfm-input"
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onInputKeyDown}
        />
        <div className="cfm-actions">
          <button type="button" className="cfm-btn" onClick={onCancel}>
            Cancel <b aria-hidden="true">Esc</b>
          </button>
          <button
            type="button"
            className="cfm-btn primary"
            onClick={submit}
            disabled={!value.trim()}
          >
            {confirmLabel} <b aria-hidden="true">↵</b>
          </button>
        </div>
      </div>
    </div>
  );
}

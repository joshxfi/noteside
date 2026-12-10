// confirm-dialog.tsx — a small themed confirmation modal (scrim + panel), used
// for destructive actions like deleting a note. Keyboard-ready: Enter confirms,
// Esc cancels, and the panel owns focus on mount so both work without a click
// (the buttons stay mouse-clickable). Matches the app's overlay design (like the
// Settings scrim) so it themes with the palette — unlike a native OS dialog.
import { useEffect, useRef } from "react";
import { trapTab } from "./list-nav";

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger,
  primary,
  onConfirm,
  onCancel,
}: {
  title: string;
  message?: string;
  confirmLabel: string;
  /** Style the confirm button as destructive (red). */
  danger?: boolean;
  /** Style the confirm button as the accent-filled default (a non-destructive go-ahead). */
  primary?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  // Own the keyboard immediately — the action that opened this (a menu item / an
  // ex-command) doesn't leave a focused element the modal can inherit from.
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  // Enter/Esc are handled at the panel level (not per-button) so no button is
  // focused — a focused button would double-fire onConfirm (its click + this).
  // Tab cycles between the two buttons and never leaves the dialog; with a
  // button focused, Enter runs that button (the native click).
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (trapTab(e, panelRef.current)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    } else if (e.key === "Enter" && e.target === e.currentTarget) {
      e.preventDefault();
      onConfirm();
    }
  };

  return (
    <div className="cfm-scrim" onMouseDown={onCancel}>
      <div
        ref={panelRef}
        className="cfm-panel"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="cfm-title">{title}</div>
        {message && <div className="cfm-msg">{message}</div>}
        <div className="cfm-actions">
          <button type="button" className="cfm-btn" onClick={onCancel}>
            Cancel <b aria-hidden="true">Esc</b>
          </button>
          <button
            type="button"
            className={"cfm-btn" + (danger ? " danger" : primary ? " primary" : "")}
            onClick={onConfirm}
          >
            {confirmLabel} <b aria-hidden="true">↵</b>
          </button>
        </div>
      </div>
    </div>
  );
}

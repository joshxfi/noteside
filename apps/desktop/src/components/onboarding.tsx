// onboarding.tsx — one-time first-launch choice: vim navigation or plain
// keyboard. Shown only when `isFirstLaunch` (settings.ts) holds; the moment the
// user picks, App persists `cfg.vimMode`, so it never appears again. Both modes
// are first-class — there is no "skip", just two equally valid doors in.
import { useEffect, useRef, useState } from "react";
import { chordLabel } from "../editor/commands";
import { BrandMark } from "./brand-mark";
import { inUntouchedFrame } from "../use-window-controls";

export function Onboarding({ onChoose }: { onChoose: (vim: boolean) => void }) {
  // Plain keyboard is the default highlight (pointer-parity reposition: vim is
  // an equal door, not the identity). `sel` moves via arrows/h/l AND hover; a
  // mouse click picks its card directly.
  const [sel, setSel] = useState<0 | 1>(1); // 0 = vim, 1 = plain keyboard
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In the landing demo this runs inside an iframe. Focusing there would
    // take the visitor's keys (Space would pick a card instead of scrolling
    // the page), so the frame waits until it is clicked.
    if (inUntouchedFrame()) return;
    ref.current?.focus({ preventScroll: true });
  }, []);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    if (k === "ArrowLeft" || k === "h") {
      e.preventDefault();
      setSel(0);
    } else if (k === "ArrowRight" || k === "l") {
      e.preventDefault();
      setSel(1);
    } else if (k === "Enter" || k === " ") {
      e.preventDefault();
      onChoose(sel === 0);
    } else if (k === "v") {
      e.preventDefault();
      onChoose(true); // v → straight to vim
    } else if (k === "p") {
      e.preventDefault();
      onChoose(false); // p → straight to plain keyboard
    }
  };

  return (
    <div className="av-empty ob" ref={ref} tabIndex={0} onKeyDown={onKeyDown}>
      <div className="av-mark" role="img" aria-label="Noteside">
        <BrandMark size={48} cursorClassName="cur" />
      </div>
      <div className="av-empty-title">How do you want to edit?</div>
      <div className="av-empty-sub">
        Both are first-class, and the mouse works everywhere either way. Pick what feels like home —
        you can change this anytime in Settings.
      </div>
      <div className="ob-cards" role="radiogroup" aria-label="Editing mode">
        <button
          type="button"
          role="radio"
          tabIndex={-1}
          aria-checked={sel === 0}
          className={"ob-card" + (sel === 0 ? " is-sel" : "")}
          onMouseEnter={() => setSel(0)}
          onClick={() => onChoose(true)}
        >
          <span className="ob-card-name">Vim</span>
          <span className="ob-card-desc">
            Modal editing that opens in normal mode. <kbd>i</kbd> to insert, <kbd>:w</kbd> to save,{" "}
            <kbd>hjkl</kbd> to move. Vim essentials, built in.
          </span>
          <span className="ob-card-keys">
            <kbd>h</kbd>
            <kbd>j</kbd>
            <kbd>k</kbd>
            <kbd>l</kbd>
          </span>
        </button>
        <button
          type="button"
          role="radio"
          tabIndex={-1}
          aria-checked={sel === 1}
          className={"ob-card" + (sel === 1 ? " is-sel" : "")}
          onMouseEnter={() => setSel(1)}
          onClick={() => onChoose(false)}
        >
          <span className="ob-card-name">Plain keyboard</span>
          <span className="ob-card-desc">
            Type like any editor. Familiar chords do everything — find, save, new note, the command
            palette.
          </span>
          <span className="ob-card-keys">
            <kbd>{chordLabel("Mod-p")}</kbd>
            <kbd>{chordLabel("Mod-s")}</kbd>
            <kbd>{chordLabel("Mod-/")}</kbd>
          </span>
        </button>
      </div>
      <div className="av-empty-keys ob-hint">
        <kbd>←</kbd> <kbd>→</kbd> move · <kbd>↵</kbd> confirm
      </div>
    </div>
  );
}

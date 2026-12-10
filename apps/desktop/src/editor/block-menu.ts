// block-menu.ts — the grip's block menu: a click on the ⋮⋮ grip
// (hover-handle.ts) selects the block and opens this menu beside it. Every
// row is a command-table entry, so each one also runs from the palette, the
// ex bar or a chord. Plain DOM in a popover (popover.ts).
//
// Keys: ↑↓ (or Ctrl-n/p) move, Home/End jump, Enter or Space runs the row,
// → on "Turn into" opens the picker, Esc closes the menu and leaves the
// block selected with focus back in the editor.
import type { Editor } from "@tiptap/core";
import { pointerMoved } from "../components/list-nav";
import {
  chordLabel,
  COMMAND_BY_ID,
  type ChordOverrides,
  type Command,
  effectiveChord,
} from "./commands";
import { openPopover } from "./popover";
import { openTurnIntoPicker } from "./turn-into-picker";

export interface BlockMenuOptions {
  dispatch: (cmd: Command) => void;
  getOverrides: () => ChordOverrides | undefined;
  notify: (msg: string) => void;
}

/** The menu's rows, in order: command id and the label shown. */
const ROWS: [id: string, label: string][] = [
  ["turnInto", "Turn into"],
  ["moveBlockUp", "Move up"],
  ["moveBlockDown", "Move down"],
  ["duplicateBlock", "Duplicate"],
  ["deleteBlock", "Delete"],
];

/** Open the menu for the block at `pos` (already node-selected). */
export function openBlockMenu(editor: Editor, pos: number, opts: BlockMenuOptions): void {
  if (editor.isDestroyed) return;
  const view = editor.view;

  // Beside the block's first line, where the grip sits. Null once the block
  // is gone, which closes the menu.
  const blockRect = (): DOMRect | null => {
    if (editor.isDestroyed) return null;
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement) || !dom.isConnected) return null;
    const r = dom.getBoundingClientRect();
    return new DOMRect(r.left - 26, r.top, 22, Math.min(r.height, 22));
  };

  let closed = false;
  const pop = openPopover({
    className: "av-blockmenu",
    owner: editor,
    anchor: blockRect,
    onDismiss: () => {
      closed = true;
    },
  });
  pop.el.setAttribute("role", "menu");
  pop.el.setAttribute("aria-label", "Block actions");

  const backToEditor = () => {
    if (!editor.isDestroyed) view.focus();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    pop.close();
  };

  const run = (id: string) => {
    close();
    if (editor.isDestroyed) return;
    if (id === "turnInto") {
      openTurnIntoPicker(editor, { notify: opts.notify, anchor: blockRect });
      return;
    }
    backToEditor();
    opts.dispatch(COMMAND_BY_ID[id]);
  };

  const moved = pointerMoved();
  const buttons: HTMLButtonElement[] = [];
  for (const [id, label] of ROWS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "av-blockmenu-row" + (id === "deleteBlock" ? " is-danger" : "");
    btn.setAttribute("role", "menuitem");
    btn.tabIndex = -1;
    const name = document.createElement("span");
    name.textContent = label;
    btn.appendChild(name);
    const cmd = COMMAND_BY_ID[id];
    const chord = cmd ? effectiveChord(cmd, opts.getOverrides()) : undefined;
    const keys = document.createElement("span");
    keys.className = "av-blockmenu-keys";
    keys.textContent = id === "turnInto" ? "›" : chord ? chordLabel(chord) : "";
    btn.appendChild(keys);
    if (id === "turnInto") btn.setAttribute("aria-haspopup", "dialog");
    btn.addEventListener("click", () => run(id));
    // Hover moves focus, so one row is lit at a time. Real pointer motion
    // only: the menu opening under a parked cursor must not take the row.
    btn.addEventListener("mousemove", (e) => {
      if (moved(e) && document.activeElement !== btn) btn.focus();
    });
    buttons.push(btn);
    pop.el.appendChild(btn);
  }

  const focusAt = (i: number) => buttons[(i + buttons.length) % buttons.length].focus();
  const current = () => buttons.indexOf(document.activeElement as HTMLButtonElement);

  pop.el.addEventListener("keydown", (e) => {
    const down = e.key === "ArrowDown" || (e.ctrlKey && e.key === "n");
    const up = e.key === "ArrowUp" || (e.ctrlKey && e.key === "p");
    if (down || up) {
      e.preventDefault();
      focusAt(current() + (down ? 1 : -1));
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      focusAt(e.key === "Home" ? 0 : buttons.length - 1);
    } else if (e.key === "ArrowRight" && current() === 0) {
      e.preventDefault();
      run("turnInto");
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      backToEditor();
    } else if (e.key === "Tab") {
      e.preventDefault(); // focus stays in the menu
    }
  });

  pop.place();
  focusAt(0);
}

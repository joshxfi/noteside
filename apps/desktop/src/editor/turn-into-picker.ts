// turn-into-picker.ts — the "Turn into" picker: a filterable list of block
// types in a popover (popover.ts), the rows the `/` menu offers minus the
// ones with no text (block-types.ts). Opened by the `turnInto` command
// (palette, `:turn`), the selection toolbar's block-type button, and the
// grip's block menu. Type to filter, ↑↓ (or Ctrl-n/p) to move, Enter to
// convert, Esc to cancel; focus goes back to the editor either way.
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { pointerMoved, scrollRowIntoView } from "../components/list-nav";
import { type BlockType, matchesBlockType, TURN_INTO_TYPES } from "./block-types";
import { syncDomSelection } from "./dom-selection";
import { openPopover } from "./popover";
import {
  applyTurnInto,
  blockTypeAt,
  TURN_INTO_ERRORS,
  type TurnTarget,
  turnIntoRefusal,
} from "./turn-into";

/** Selector for focus guards: the picker owns focus while it's open. */
export const TURN_INTO_PICKER_SELECTOR = ".av-turninto";

/** Where the selection's block sits on screen, for anchoring. */
function selectionRect(editor: Editor): DOMRect | null {
  if (editor.isDestroyed) return null;
  const view = editor.view;
  const sel = view.state.selection;
  try {
    // A selected block (the grip): its first line, so a long list doesn't
    // push the picker off screen.
    const dom = sel instanceof NodeSelection ? view.nodeDOM(sel.from) : null;
    if (dom instanceof HTMLElement) {
      const r = dom.getBoundingClientRect();
      return new DOMRect(r.left, r.top, r.width, Math.min(r.height, 24));
    }
    const at = view.coordsAtPos(sel.from);
    return new DOMRect(at.left, at.top, 0, at.bottom - at.top);
  } catch {
    return null;
  }
}

function refocus(editor: Editor): void {
  if (editor.isDestroyed) return;
  editor.view.focus();
  if (editor.state.selection instanceof TextSelection) syncDomSelection(editor);
}

export interface TurnIntoPickerOptions {
  notify: (msg: string) => void;
  /** Where to sit; the selection's block when absent. */
  anchor?: () => DOMRect | null;
  /** Runs when the picker closes without converting (Esc, a click away). */
  onCancel?: () => void;
}

/** Open the picker for the selection's blocks. False (and a message) when
 *  nothing there can change type. */
export function openTurnIntoPicker(editor: Editor, opts: TurnIntoPickerOptions): boolean {
  if (editor.isDestroyed) return false;
  const refusal = turnIntoRefusal(editor.state);
  if (refusal) {
    opts.notify(TURN_INTO_ERRORS[refusal]);
    return false;
  }
  const current = blockTypeAt(editor.state);

  let done = false;
  const pop = openPopover({
    className: "av-turninto",
    owner: editor,
    anchor: opts.anchor ?? (() => selectionRect(editor)),
    onDismiss: () => {
      done = true;
      opts.onCancel?.();
    },
  });
  pop.el.setAttribute("role", "dialog");
  pop.el.setAttribute("aria-label", "Turn into");

  const input = document.createElement("input");
  input.type = "text";
  input.className = "av-langpick-input";
  input.placeholder = "Turn into";
  input.spellcheck = false;
  input.autocapitalize = "off";
  input.setAttribute("aria-label", "Filter block types");
  const list = document.createElement("div");
  list.className = "av-langpick-list";
  list.setAttribute("role", "listbox");
  pop.el.append(input, list);

  let rows: (BlockType & { turnInto: TurnTarget })[] = [];
  let selected = 0;
  const moved = pointerMoved();

  const finish = (target: TurnTarget | null) => {
    if (done) return;
    done = true;
    pop.close();
    if (editor.isDestroyed) return;
    if (target) {
      const refused = applyTurnInto(editor.view, target);
      if (refused) opts.notify(TURN_INTO_ERRORS[refused]);
    } else opts.onCancel?.();
    refocus(editor);
  };

  const paint = () => {
    for (let i = 0; i < list.children.length; i++) {
      list.children[i].classList.toggle("is-selected", i === selected);
      list.children[i].setAttribute("aria-selected", String(i === selected));
    }
    scrollRowIntoView(list, selected);
  };
  const render = () => {
    rows = TURN_INTO_TYPES.filter((t) => matchesBlockType(input.value.trim(), t));
    selected = Math.min(selected, Math.max(0, rows.length - 1));
    list.textContent = "";
    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "av-langpick-empty";
      empty.textContent = "No matching block type";
      list.appendChild(empty);
    }
    rows.forEach((row, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "av-langpick-row av-turninto-row" + (row.turnInto === current ? " is-current" : "");
      btn.setAttribute("role", "option");
      const title = document.createElement("span");
      title.textContent = row.title;
      const hint = document.createElement("span");
      hint.className = "av-turninto-hint";
      hint.textContent = row.hint;
      btn.append(title, hint);
      btn.addEventListener("mousedown", (e) => e.preventDefault()); // keep the input focused
      btn.addEventListener("click", () => finish(row.turnInto));
      btn.addEventListener("mousemove", (e) => {
        if (!moved(e) || selected === i) return;
        selected = i;
        paint();
      });
      list.appendChild(btn);
    });
    paint();
    pop.place();
  };

  input.addEventListener("input", () => {
    selected = 0;
    render();
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const down = e.key === "ArrowDown" || (e.ctrlKey && e.key === "n");
    const up = e.key === "ArrowUp" || (e.ctrlKey && e.key === "p");
    if (down || up) {
      e.preventDefault();
      if (rows.length) selected = (selected + (down ? 1 : -1) + rows.length) % rows.length;
      paint();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = rows[selected];
      if (row) finish(row.turnInto);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish(null);
    } else if (e.key === "Tab") {
      e.preventDefault(); // focus stays in the picker
    }
  });

  render();
  // Open on the block's current type.
  const at = rows.findIndex((r) => r.turnInto === current);
  if (at > 0) {
    selected = at;
    paint();
  }
  input.focus();
  return true;
}

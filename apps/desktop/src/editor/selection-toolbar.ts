// selection-toolbar.ts — the floating format bar over a text selection:
// Bold, Italic, Strikethrough, Inline code, Link, and the block's type
// ("Turn into"). One plain-DOM element per editor (the table-toolbar.ts
// pattern), destroyed with it. Every button runs the same command-table
// entry the palette and the chords run, and its tooltip names the user's
// chord for it.
//
// When it shows. A user's gesture arms it: a mouseup after a mousedown in the
// text, or a Shift-navigation key. The selection change that follows shows
// it once things settle. Nothing else shows it, so a find match, a fresh
// note's selected title or a block move never pops it up. It hides when the
// selection collapses or moves, on a mousedown in the text, on Esc (non-vim:
// the selection stays), when focus leaves the text, in code, for a block
// selection, and outside vim's insert mode. A doc change with the selection
// in place (Bold applied) keeps it up and refreshes the lit buttons.
//
// Cost: hidden, a transaction costs two identity checks and a selection
// compare. The rects and the mark checks (over the selection only) run when
// it shows, refreshes or follows a scroll.
//
// Keyboard: Alt-F10 (`focusToolbar`) moves focus into it, the ARIA toolbar
// convention: ←→ move, Home/End jump, Enter or Space presses, Esc or Tab
// goes back to the text with the selection as it was.
import { type Editor, Extension, isMarkActive } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { turnTargetTitle } from "./block-types";
import {
  type ChordOverrides,
  type Command,
  chordLabel,
  COMMAND_BY_ID,
  effectiveChord,
} from "./commands";
import { syncDomSelection } from "./dom-selection";
import { blockTypeAt, turnIntoRefusal } from "./turn-into";
import { openTurnIntoPicker } from "./turn-into-picker";

export interface SelectionToolbarOptions {
  dispatch: (cmd: Command) => void;
  getOverrides: () => ChordOverrides | undefined;
  /** May it show right now? (vim: insert mode only.) */
  allow: () => boolean;
  notify: (msg: string) => void;
}

interface MarkButton {
  id: string;
  label: string;
  /** The mark whose presence lights the button. */
  mark: string;
  className: string;
}

const MARKS: MarkButton[] = [
  { id: "bold", label: "B", mark: "bold", className: "is-bold" },
  { id: "italic", label: "I", mark: "italic", className: "is-italic" },
  { id: "strike", label: "S", mark: "strike", className: "is-strike" },
  { id: "code", label: "</>", mark: "code", className: "is-code" },
  { id: "editLink", label: "Link", mark: "link", className: "is-link" },
];

const SHIFT_NAV = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/** After a gesture, how long the selection must sit still before the bar
 *  shows (keyboard), or the wait for the browser's last selection update
 *  (pointer). */
const KEY_SETTLE_MS = 250;
const POINTER_SETTLE_MS = 60;
/** How long a gesture keeps the bar armed for the selection change it causes. */
const ARM_MS = 500;

/** Alt-F10's way in, per view. */
const focusers = new WeakMap<EditorView, () => boolean>();

/** Move focus into the editor's selection toolbar, showing it for the
 *  current selection. False when the selection has nothing to format. */
export function focusSelectionToolbar(editor: Editor): boolean {
  return focusers.get(editor.view)?.() ?? false;
}

function tooltip(cmd: Command | undefined, overrides: ChordOverrides | undefined): string {
  if (!cmd) return "";
  const chord = effectiveChord(cmd, overrides);
  const title = cmd.title.replace(/…$/, "");
  return chord ? `${title} (${chordLabel(chord)})` : title;
}

export const SelectionToolbar = Extension.create<SelectionToolbarOptions>({
  name: "nsSelectionToolbar",

  addOptions() {
    return {
      dispatch: () => {},
      getOverrides: () => undefined,
      allow: () => true,
      notify: () => {},
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const options = this.options;
    // Shared between the plugin view (which owns the DOM) and the keydown
    // prop below.
    const ui: {
      armed: false | "pointer" | "key";
      armedAt: number;
      visible: boolean;
      hide: () => void;
    } = {
      armedAt: 0,
      armed: false,
      visible: false,
      hide: () => {},
    };

    return [
      new Plugin({
        key: new PluginKey("nsSelectionToolbar"),
        props: {
          handleKeyDown(_view, e) {
            if (e.key === "Escape" && ui.visible) {
              ui.armed = false;
              ui.hide();
              return true; // the selection stays
            }
            // Shift-navigation arms (Mod-Shift-Up/Down is the block move);
            // a plain key disarms. Modifier chords leave it be: Mod-c
            // copies the selection the bar is over.
            const mod = e.metaKey || e.ctrlKey;
            const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
            if (e.shiftKey && SHIFT_NAV.has(e.key) && !(mod && vertical)) {
              ui.armed = "key";
              ui.armedAt = Date.now();
            } else if (!mod && !e.altKey && e.key !== "Shift") ui.armed = false;
            return false;
          },
        },
        view(view) {
          const bar = document.createElement("div");
          bar.className = "av-selbar";
          bar.setAttribute("role", "toolbar");
          bar.setAttribute("aria-label", "Formatting");

          const buttons: HTMLButtonElement[] = [];
          const markButtons: [MarkButton, HTMLButtonElement][] = [];
          const addButton = (label: string, className: string, onPress: () => void) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `av-selbar-btn ${className}`;
            btn.textContent = label;
            btn.tabIndex = buttons.length === 0 ? 0 : -1;
            // keep the editor focused and the selection drawn
            btn.addEventListener("mousedown", (e) => e.preventDefault());
            btn.addEventListener("click", onPress);
            buttons.push(btn);
            bar.appendChild(btn);
            return btn;
          };
          for (const m of MARKS) {
            const btn = addButton(m.label, m.className, () => {
              const cmd = COMMAND_BY_ID[m.id];
              if (!cmd) return;
              // A format command focuses the text; pressed from the keyboard,
              // focus stays on the button (the toolbar convention). Link
              // opens its own field, which takes focus.
              const fromKeys = document.activeElement === btn;
              options.dispatch(cmd);
              // Tiptap's focus() lands in a frame callback; follow it.
              if (fromKeys && m.id !== "editLink") {
                requestAnimationFrame(() => {
                  if (ui.visible) btn.focus();
                });
              }
            });
            btn.setAttribute("aria-pressed", "false");
            markButtons.push([m, btn]);
          }
          const sep = document.createElement("span");
          sep.className = "av-selbar-sep";
          sep.setAttribute("aria-hidden", "true");
          bar.appendChild(sep);
          const turnBtn = addButton("Text", "is-turn", () => {
            ui.armed = false;
            hide();
            openTurnIntoPicker(editor, { notify: options.notify });
          });
          turnBtn.setAttribute("aria-haspopup", "dialog");

          let scroller: HTMLElement | null = null;
          let raf = 0;
          let timer = 0;
          const onScroll = () => {
            if (!ui.visible || raf) return;
            raf = requestAnimationFrame(() => {
              raf = 0;
              place();
            });
          };
          // The plugin view is constructed BEFORE EditorContent attaches
          // view.dom to the page; attach on first use.
          const host = (): HTMLElement | null => {
            if (bar.isConnected) return bar.parentElement;
            const h = view.dom.closest(".av-cm") as HTMLElement | null;
            if (!h) return null;
            h.appendChild(bar);
            scroller = h.querySelector(".av-editor-scroll");
            scroller?.addEventListener("scroll", onScroll, { passive: true });
            return h;
          };

          /** Whether the current selection is one the bar formats. */
          const formattable = (): boolean => {
            if (editor.isDestroyed || !options.allow()) return false;
            const sel = view.state.selection;
            if (!(sel instanceof TextSelection) || sel.empty) return false;
            if (sel.$from.parent.type.spec.code || sel.$to.parent.type.spec.code) return false;
            let text = false;
            view.state.doc.nodesBetween(sel.from, sel.to, (n) => {
              if (text) return false;
              if (n.isText && n.text) text = true;
              return !text;
            });
            return text;
          };

          const refresh = () => {
            const state = view.state;
            const overrides = options.getOverrides();
            for (const [m, btn] of markButtons) {
              const on = isMarkActive(state, m.mark);
              btn.classList.toggle("is-active", on);
              btn.setAttribute("aria-pressed", String(on));
              btn.title = tooltip(COMMAND_BY_ID[m.id], overrides);
            }
            const type = blockTypeAt(state);
            turnBtn.textContent = `${type ? turnTargetTitle(type) : "Turn into"} ▾`;
            const blocked = turnIntoRefusal(state) !== null;
            turnBtn.disabled = blocked;
            turnBtn.title = blocked
              ? "Blocks in a table keep their type"
              : tooltip(COMMAND_BY_ID.turnInto, overrides);
            place();
          };

          function place() {
            const h = host();
            if (!h || !ui.visible) return;
            const { from, to } = view.state.selection;
            let start: { left: number; top: number; bottom: number };
            let end: { left: number; right: number; top: number; bottom: number };
            try {
              start = view.coordsAtPos(from, 1);
              end = view.coordsAtPos(to, -1);
            } catch {
              hide();
              return;
            }
            const hostRect = h.getBoundingClientRect();
            const view_ = scroller?.getBoundingClientRect() ?? hostRect;
            const top = Math.min(start.top, end.top);
            const bottom = Math.max(start.bottom, end.bottom);
            // Scrolled out of sight: hide until it comes back.
            const offscreen = bottom < view_.top || top > view_.bottom;
            bar.classList.toggle("is-visible", !offscreen);
            if (offscreen) return;
            const w = bar.offsetWidth;
            const hgt = bar.offsetHeight;
            const oneLine = Math.abs(start.top - end.top) < 2;
            const mid = oneLine ? (start.left + end.right) / 2 : start.left + w / 2;
            const maxLeft = Math.max(4, h.clientWidth - w - 4);
            const left = Math.min(maxLeft, Math.max(4, mid - w / 2 - hostRect.left));
            // Above the selection; below it when there's no room, and in a
            // table, where the table toolbar sits above the rows.
            const $from = view.state.selection.$from;
            let inTable = false;
            for (let d = $from.depth; d > 0 && !inTable; d--) {
              inTable = $from.node(d).type.name === "table";
            }
            const above = top - hostRect.top - hgt - 8;
            const below = bottom - hostRect.top + 8;
            const minTop = view_.top - hostRect.top + 4;
            const y = inTable || above < minTop ? below : above;
            const maxTop = Math.max(4, h.clientHeight - hgt - 4);
            bar.style.left = `${left}px`;
            bar.style.top = `${Math.min(maxTop, Math.max(4, y))}px`;
          }

          function show() {
            if (!formattable()) return;
            if (!host()) return;
            ui.visible = true;
            bar.classList.add("is-visible");
            refresh();
          }

          /** Hide it. Focus inside it goes back to the text unless focus is
           *  already on its way somewhere else (`refocus` false). */
          function hide(refocus = true) {
            if (timer) {
              clearTimeout(timer);
              timer = 0;
            }
            if (!ui.visible) return;
            ui.visible = false;
            bar.classList.remove("is-visible");
            if (refocus && bar.contains(document.activeElement)) backToText();
          }

          const schedule = () => {
            if (timer) clearTimeout(timer);
            const ms = ui.armed === "pointer" ? POINTER_SETTLE_MS : KEY_SETTLE_MS;
            timer = window.setTimeout(() => {
              timer = 0;
              if (ui.armed && view.hasFocus()) show();
            }, ms);
          };
          ui.hide = hide;

          const backToText = () => {
            if (editor.isDestroyed) return;
            view.focus();
            syncDomSelection(editor);
          };

          // Pointer: a mousedown in the text hides and disarms; the mouseup
          // that ends that gesture (anywhere) arms and shows.
          let pressing = false;
          const onDown = (e: MouseEvent) => {
            if (e.button !== 0) return;
            pressing = true;
            ui.armed = false;
            hide();
          };
          const onUp = () => {
            if (!pressing) return;
            pressing = false;
            ui.armed = "pointer";
            ui.armedAt = Date.now();
            schedule();
          };
          // Focus leaving the text for anywhere but the bar hides it.
          const onBlur = (e: FocusEvent) => {
            const to = e.relatedTarget as Node | null;
            if (to && bar.contains(to)) return;
            ui.armed = false;
            hide(false);
          };
          const onBarBlur = (e: FocusEvent) => {
            const to = e.relatedTarget as Node | null;
            if (to && (bar.contains(to) || view.dom.contains(to))) return;
            ui.armed = false;
            hide(false);
          };

          // Roving focus inside the bar.
          const enabled = () => buttons.filter((b) => !b.disabled);
          const focusButton = (btn: HTMLButtonElement) => {
            for (const b of buttons) b.tabIndex = b === btn ? 0 : -1;
            btn.focus();
          };
          const onBarKey = (e: KeyboardEvent) => {
            const list = enabled();
            const at = list.indexOf(document.activeElement as HTMLButtonElement);
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              const step = e.key === "ArrowRight" ? 1 : -1;
              focusButton(list[(at + step + list.length) % list.length]);
            } else if (e.key === "Home" || e.key === "End") {
              e.preventDefault();
              focusButton(list[e.key === "Home" ? 0 : list.length - 1]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              ui.armed = false;
              hide(); // focus goes back to the text, the selection as it was
            } else if (e.key === "Tab") {
              e.preventDefault();
              backToText();
            }
          };

          focusers.set(view, () => {
            if (!formattable()) return false;
            ui.armed = "key";
            if (!ui.visible) show();
            if (!ui.visible) return false;
            const first = buttons.find((b) => b.tabIndex === 0 && !b.disabled) ?? enabled()[0];
            if (first) focusButton(first);
            return true;
          });

          view.dom.addEventListener("mousedown", onDown);
          document.addEventListener("mouseup", onUp);
          view.dom.addEventListener("blur", onBlur);
          bar.addEventListener("focusout", onBarBlur);
          bar.addEventListener("keydown", onBarKey);

          return {
            update(v, prev) {
              const sel = v.state.selection;
              const selChanged = !prev.selection.eq(sel);
              const docChanged = prev.doc !== v.state.doc;
              if (!selChanged && !docChanged) {
                if (ui.visible && !options.allow()) hide();
                return;
              }
              if (selChanged) {
                hide();
                // Only a change that follows the gesture closely: a chord the
                // keydown prop never sees (F3, Mod-z) must not show it.
                if (ui.armed && !pressing && Date.now() - ui.armedAt < ARM_MS) schedule();
                return;
              }
              // The doc changed under a selection that stayed put (Bold).
              if (ui.visible) {
                if (formattable()) refresh();
                else hide();
              }
            },
            destroy() {
              if (raf) cancelAnimationFrame(raf);
              if (timer) clearTimeout(timer);
              focusers.delete(view);
              view.dom.removeEventListener("mousedown", onDown);
              document.removeEventListener("mouseup", onUp);
              view.dom.removeEventListener("blur", onBlur);
              scroller?.removeEventListener("scroll", onScroll);
              bar.remove();
            },
          };
        },
      }),
    ];
  },
});

// link-editor.ts — the `editLink` popover: a URL field anchored under the
// selection. Plain DOM, one element per open (no React, the table-toolbar.ts
// pattern), appended to the editor's `.av-cm` host.
//
// What it edits, fixed when it opens:
// - a caret inside a link: the whole link (its mark range);
// - a ranged selection: exactly that range;
// - a caret outside any link: nothing yet, so Enter inserts the URL as
//   linked text at the caret.
// Enter applies, an empty field removes the link, Esc cancels. Focus goes
// back to the editor selection-first (one dispatched transaction, then
// view.focus, then the DOM selection sync), the WebKit rule for programmatic
// selection on the keyboard path.
import { type Editor, getMarkRange } from "@tiptap/core";
import { isAllowedUri } from "@tiptap/extension-link";
import { TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { syncDomSelection } from "./dom-selection";

/** The open popover's closer per view, so a second open replaces the first. */
const openPopovers = new WeakMap<EditorView, () => void>();

/** Selector for focus guards: the popover owns focus while it's open. */
export const LINK_EDITOR_SELECTOR = ".av-linkedit";

export function openLinkEditor(editor: Editor, notify: (msg: string) => void): void {
  const view = editor.view;
  openPopovers.get(view)?.();
  const host = view.dom.closest(".av-cm") as HTMLElement | null;
  if (!host) return;

  const { state } = view;
  const linkType = state.schema.marks.link;
  if (!linkType) return;
  let { from, to } = state.selection;
  // A caret in a link, or a selection inside one link (a double-clicked
  // word of it), edits the whole link rather than splitting it.
  const range = getMarkRange(state.doc.resolve(from), linkType);
  if (range && range.from <= from && to <= range.to) ({ from, to } = range);
  const current = (editor.getAttributes("link").href as string | undefined) ?? "";

  const box = document.createElement("div");
  box.className = "av-linkedit";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Edit link");
  const input = document.createElement("input");
  input.className = "av-linkedit-input";
  input.type = "text";
  input.inputMode = "url";
  input.spellcheck = false;
  input.autocomplete = "off";
  input.placeholder = "Paste or type a link";
  input.value = current;
  input.setAttribute("aria-label", "Link address");
  const hint = document.createElement("div");
  hint.className = "av-linkedit-hint";
  hint.textContent = current
    ? "Enter applies. Clear the field to remove the link. Esc cancels."
    : "Enter applies. Esc cancels.";
  box.append(input, hint);
  // Clicks on the hint mustn't blur the field (blur cancels).
  box.addEventListener("mousedown", (e) => {
    if (e.target !== input) e.preventDefault();
  });

  const scroller = host.querySelector(".av-editor-scroll");
  let raf = 0;
  // Below the selection; above it when that would run past the host's
  // bottom; and always inside the host, so a selection scrolled out of view
  // never leaves the focused field invisible.
  const place = () => {
    const at = view.coordsAtPos(from);
    const hostRect = host.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const maxLeft = Math.max(4, host.clientWidth - w - 4);
    box.style.left = `${Math.min(maxLeft, Math.max(4, at.left - hostRect.left))}px`;
    const maxTop = Math.max(4, host.clientHeight - h - 4);
    let top = at.bottom - hostRect.top + 6;
    if (top > maxTop) top = at.top - hostRect.top - h - 6;
    box.style.top = `${Math.min(maxTop, Math.max(4, top))}px`;
  };
  const onScroll = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      place();
    });
  };

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (raf) cancelAnimationFrame(raf);
    scroller?.removeEventListener("scroll", onScroll);
    editor.off("destroy", close);
    if (openPopovers.get(view) === close) openPopovers.delete(view);
    box.remove();
  };
  const backToEditor = () => {
    if (editor.isDestroyed) return;
    view.focus();
    syncDomSelection(editor);
  };

  const apply = () => {
    const href = input.value.trim();
    if (href && !isAllowedUri(href)) {
      notify(`not a link address: ${href}`);
      return; // keep the field open to fix it
    }
    close();
    if (editor.isDestroyed) return;
    // Positions are from open time; anything else changing the doc while the
    // field had focus would be unusual, but never write past the end.
    const size = view.state.doc.content.size;
    if (to > size) {
      backToEditor();
      return;
    }
    const tr = view.state.tr;
    let end = to;
    if (!href) {
      if (from === to) {
        backToEditor();
        return;
      }
      tr.removeMark(from, to, linkType);
    } else {
      if (from === to) {
        tr.insertText(href, from);
        end = from + href.length;
      } else {
        tr.removeMark(from, to, linkType);
      }
      tr.addMark(from, end, linkType.create({ href }));
      // A code span or code block refuses the mark; say so rather than
      // pretending (and drop the inserted text with the transaction).
      if (!tr.doc.rangeHasMark(from, end, linkType)) {
        notify("links can't go in code");
        backToEditor();
        return;
      }
    }
    tr.setSelection(TextSelection.create(tr.doc, end));
    // Link marks are inclusive (autolink), so typing on would extend it.
    if (href) tr.removeStoredMark(linkType);
    view.dispatch(tr.setMeta("preventAutolink", true).scrollIntoView());
    backToEditor();
  };

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      apply();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      backToEditor();
    }
  });
  // Focus moving elsewhere in the page cancels. The window losing focus
  // (switching apps to copy the address) fires blur too, but the field stays
  // the active element, so the popover stays open.
  input.addEventListener("blur", () => {
    if (document.activeElement !== input) close();
  });

  host.appendChild(box);
  place();
  scroller?.addEventListener("scroll", onScroll, { passive: true });
  editor.on("destroy", close);
  openPopovers.set(view, close);
  input.focus();
  input.select();
}

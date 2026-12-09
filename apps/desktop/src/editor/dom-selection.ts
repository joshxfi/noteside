// dom-selection.ts — the WebKit selection rule for programmatic selection on
// the keyboard path (AGENTS.md): after dispatching a selection from a keydown,
// make the DOM selection match state at once. Shared by the vim layer and the
// editor's block ops.
import type { Editor } from "@tiptap/core";

/** Force the DOM selection to match state. A selectionchange task queued
 *  BEFORE our dispatch (a click, a stale native caret) otherwise fires after
 *  the keydown handler, and ProseMirror's observer "repairs" the state
 *  selection back to wherever the DOM still pointed — teleporting the caret
 *  out from under a motion. Handlers read the LIVE DOM, so making it match
 *  state now defuses every queued stale event. */
export function syncDomSelection(editor: Editor): void {
  const view = editor.view;
  if (!view.hasFocus()) return;
  try {
    const { anchor, head } = view.state.selection;
    const sel = window.getSelection();
    if (!sel) return;
    const $head = view.domAtPos(head);
    if (anchor === head) {
      sel.collapse($head.node, $head.offset);
    } else {
      const $anchor = view.domAtPos(anchor);
      sel.setBaseAndExtent($anchor.node, $anchor.offset, $head.node, $head.offset);
    }
  } catch {
    /* atom boundaries etc. — PM's own sync already handled those */
  }
}

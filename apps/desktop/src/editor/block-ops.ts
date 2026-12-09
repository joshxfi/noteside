// block-ops.ts — block-level commands as STATE-pure functions (EditorState in,
// Transaction or null out), so block-ops.test.ts drives them against the
// app's real schema with no view. editor.tsx dispatches the result.
import type { EditorState, Transaction } from "@tiptap/pm/state";

/** Flip `checked` on the task items the selection touches: the caret's
 *  nearest task item, or every item whose own first line a range crosses
 *  (never an ancestor item whose child alone holds the caret). Any unchecked
 *  item among them checks them all; otherwise they all uncheck. Null when the
 *  selection is in no task item. */
export function toggleTaskTr(state: EditorState): Transaction | null {
  const { from, to } = state.selection;
  const items: number[] = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name !== "taskItem") return true;
    const line = node.firstChild;
    const lineFrom = pos + 1;
    const lineTo = lineFrom + (line?.nodeSize ?? 0);
    // positions strictly inside the item's first line
    if (from < lineTo && to > lineFrom) items.push(pos);
    return true;
  });
  if (items.length === 0) return null;
  const check = items.some((pos) => !state.doc.nodeAt(pos)!.attrs.checked);
  const tr = state.tr;
  for (const pos of items) {
    const node = tr.doc.nodeAt(pos)!;
    if (node.attrs.checked !== check) tr.setNodeAttribute(pos, "checked", check);
  }
  return tr;
}

/** Whether the selection head sits in a table's first row, the header row
 *  in GFM (a pipe table always has exactly one). */
export function inHeaderRow(state: EditorState): boolean {
  const $head = state.selection.$head;
  for (let d = $head.depth; d >= 1; d--) {
    if ($head.node(d).type.name === "tableRow") return $head.index(d - 1) === 0;
  }
  return false;
}

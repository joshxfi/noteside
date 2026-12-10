// block-ops.ts — block-level commands as STATE-pure functions (EditorState in,
// Transaction or null out), so block-ops.test.ts drives them against the
// app's real schema with no view. editor.tsx dispatches the result.
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection, Selection, type EditorState, type Transaction } from "@tiptap/pm/state";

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

// The units a move carries, nearest first; anything else moves its top-level
// block. A caret in a code block moves the whole block: its lines are text.
const UNITS = new Set(["listItem", "taskItem", "tableRow"]);

interface UnitRange {
  parent: PMNode;
  /** Child indices in `parent` of the first and last unit moved. */
  first: number;
  last: number;
  from: number;
  to: number;
  rows: boolean;
}

/** The sibling units the selection covers: the nearest list item, task item,
 *  or table row around each end, widened to the depth where both ends share
 *  a parent; else the top-level blocks. */
function unitRange(state: EditorState): UnitRange | null {
  const sel = state.selection;
  const doc = state.doc;
  if (sel instanceof NodeSelection && (sel.$from.depth === 0 || UNITS.has(sel.node.type.name))) {
    const i = sel.$from.index();
    const rows = sel.node.type.name === "tableRow";
    return { parent: sel.$from.parent, first: i, last: i, from: sel.from, to: sel.to, rows };
  }
  // A cell selection has one range per cell; span them all.
  let lo = sel.from;
  let hi = sel.to;
  for (const r of sel.ranges) {
    lo = Math.min(lo, r.$from.pos);
    hi = Math.max(hi, r.$to.pos);
  }
  const $from = doc.resolve(lo);
  const $to = doc.resolve(hi);
  if ($from.depth < 1 || $to.depth < 1) return null;
  let d = 1;
  for (let k = $from.depth; k > 1; k--) {
    if (UNITS.has($from.node(k).type.name)) {
      d = k;
      break;
    }
  }
  const fits = (k: number) =>
    k === 1 ||
    ($to.depth >= k &&
      $to.start(k - 1) === $from.start(k - 1) &&
      UNITS.has($from.node(k).type.name) &&
      UNITS.has($to.node(k).type.name));
  while (!fits(d)) d--;
  return {
    parent: $from.node(d - 1),
    first: $from.index(d - 1),
    last: $to.index(d - 1),
    from: $from.before(d),
    to: $to.after(d),
    rows: $from.node(d).type.name === "tableRow",
  };
}

/** Move the caret's block (a list item, a table row, else its top-level
 *  block) one sibling up or down, the selection riding along. Null at the
 *  edge of its parent, and for table rows across the header row (GFM's
 *  first row is the header, so a body row can't take its place). The vim
 *  line-unit rule, minus code lines. */
export function moveBlockTr(state: EditorState, dir: 1 | -1): Transaction | null {
  const unit = unitRange(state);
  if (!unit) return null;
  const { parent, first, last, from, to, rows } = unit;
  const moved: PMNode[] = [];
  for (let i = first; i <= last; i++) moved.push(parent.child(i));
  let start: number;
  let end: number;
  let content: Fragment;
  let delta: number;
  if (dir < 0) {
    if (first === 0 || (rows && first === 1)) return null;
    const prev = parent.child(first - 1);
    start = from - prev.nodeSize;
    end = to;
    content = Fragment.fromArray([...moved, prev]);
    delta = -prev.nodeSize;
  } else {
    if (last >= parent.childCount - 1 || (rows && first === 0)) return null;
    const next = parent.child(last + 1);
    start = from;
    end = to + next.nodeSize;
    content = Fragment.fromArray([next, ...moved]);
    delta = next.nodeSize;
  }
  const lo = dir < 0 ? first - 1 : first;
  const hi = dir < 0 ? last + 1 : last + 2;
  if (!parent.canReplace(lo, hi, content)) return null;
  const tr = state.tr.replaceWith(start, end, content);
  // Every selection end sits inside the moved range, so it shifts by delta.
  shiftSelection(state, tr, delta, from + delta);
  return tr;
}

/** Shift every selection end by `delta` (they all sit in a range that moved
 *  by it); fall back to the nearest valid spot at `fallback`. */
function shiftSelection(state: EditorState, tr: Transaction, delta: number, fallback: number) {
  const json = state.selection.toJSON() as Record<string, unknown>;
  for (const k of ["anchor", "head", "pos"]) {
    if (typeof json[k] === "number") json[k] = (json[k] as number) + delta;
  }
  try {
    tr.setSelection(Selection.fromJSON(tr.doc, json));
  } catch {
    tr.setSelection(Selection.near(tr.doc.resolve(fallback)));
  }
}

/** Duplicate the caret's block (the same units `moveBlockTr` moves) right
 *  below it; the selection moves onto the copy. A top-level list lands as
 *  more items of the same list, since markdown would merge two adjacent
 *  lists of one kind on reopen anyway. Null for a table's header row. */
export function duplicateBlockTr(state: EditorState): Transaction | null {
  const unit = unitRange(state);
  if (!unit) return null;
  const { parent, first, last, from, to, rows } = unit;
  // A copy of the header row would be a second row of header cells, which GFM
  // saves as a body row: the note would reopen with a different shape.
  if (rows && first === 0) return null;
  const copies: PMNode[] = [];
  for (let i = first; i <= last; i++) copies.push(parent.child(i));
  if (!parent.canReplace(last + 1, last + 1, Fragment.fromArray(copies))) return null;
  const tr = state.tr.insert(to, copies);
  shiftSelection(state, tr, to - from, to);
  // Two lists of one kind side by side: join them, the reopened shape. The
  // selection maps through the join.
  const $at = tr.doc.resolve(to);
  const before = $at.nodeBefore;
  const after = $at.nodeAfter;
  if (before && after && before.type === after.type && /List$/.test(before.type.name)) {
    tr.join(to);
  }
  return tr;
}

/** Delete the caret's block (the units `moveBlockTr` moves). The caret goes
 *  to the block after it, else the one before. The sole item of a list or
 *  the last paragraph of a quote takes the emptied wrapper along, and the
 *  last block of a note leaves an empty paragraph. Null for a table's header
 *  row (GFM needs one). */
export function deleteBlockTr(state: EditorState): Transaction | null {
  const unit = unitRange(state);
  if (!unit) return null;
  const { parent, first, last, from, to, rows } = unit;
  if (rows && first === 0) return null;
  const tr = state.tr;
  if (parent.type.name === "doc" && first === 0 && last === parent.childCount - 1) {
    tr.replaceWith(from, to, state.schema.nodes.paragraph.create());
    tr.setSelection(Selection.atStart(tr.doc));
    return tr;
  }
  tr.deleteRange(from, to);
  const at = Math.min(tr.mapping.map(from, -1), tr.doc.content.size);
  tr.setSelection(Selection.near(tr.doc.resolve(at), 1));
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

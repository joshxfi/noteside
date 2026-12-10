// Block ops over REAL ProseMirror state from the app's schema: markdown in,
// the op's transaction applied, markdown out — the same loop exec.test.ts
// runs for vim.
import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node as PMNode } from "@tiptap/pm/model";
import {
  type Command,
  EditorState,
  NodeSelection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { addColumnBefore, addRowBefore } from "@tiptap/pm/tables";
import {
  deleteBlockTr,
  duplicateBlockTr,
  inHeaderRow,
  moveBlockTr,
  toggleTaskTr,
} from "./block-ops";
import { markdownExtensions, privateMarked } from "./extensions";

const exts = markdownExtensions();
const schema = getSchema(exts);
const manager = new MarkdownManager({ marked: privateMarked(), extensions: exts });
const docOf = (md: string): PMNode => schema.nodeFromJSON(manager.parse(md));
const md = (doc: PMNode): string => manager.serialize(doc.toJSON()).trim();

/** Text position of `needle` (offset `at` into it) inside a textblock. */
function posOf(doc: PMNode, needle: string, at = 0): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found !== -1) return false;
    if (node.isTextblock) {
      const i = node.textContent.indexOf(needle);
      if (i !== -1) found = pos + 1 + i + at;
      return false;
    }
    return true;
  });
  if (found === -1) throw new Error(`no "${needle}" in doc`);
  return found;
}

function stateOf(source: string, anchor: string, head?: string): EditorState {
  const doc = docOf(source);
  const a = posOf(doc, anchor);
  const h = head === undefined ? a : posOf(doc, head);
  return EditorState.create({ doc, selection: TextSelection.create(doc, a, h) });
}

describe("toggleTask", () => {
  const run = (state: EditorState) => {
    const tr = toggleTaskTr(state);
    return tr ? md(state.apply(tr).doc) : null;
  };

  it("checks and unchecks the caret's item", () => {
    expect(run(stateOf("- [ ] a\n- [ ] b", "b"))).toBe("- [ ] a\n- [x] b");
    expect(run(stateOf("- [x] a\n- [ ] b", "a"))).toBe("- [ ] a\n- [ ] b");
  });

  it("a caret in a nested item flips that item only", () => {
    const src = "- [ ] outer\n  - [ ] inner";
    expect(run(stateOf(src, "inner"))).toBe("- [ ] outer\n  - [x] inner");
    expect(run(stateOf(src, "outer"))).toBe("- [x] outer\n  - [ ] inner");
  });

  it("a range checks every item it crosses, or unchecks when all are done", () => {
    expect(run(stateOf("- [x] a\n- [ ] b\n- [ ] c", "a", "b"))).toBe("- [x] a\n- [x] b\n- [ ] c");
    expect(run(stateOf("- [x] a\n- [x] b\n- [ ] c", "a", "b"))).toBe("- [ ] a\n- [ ] b\n- [ ] c");
  });

  it("is null outside a task list", () => {
    expect(toggleTaskTr(stateOf("plain\n\n- bullet", "plain"))).toBeNull();
    expect(toggleTaskTr(stateOf("plain\n\n- bullet", "bullet"))).toBeNull();
  });
});

describe("moveBlock", () => {
  /** Move from a caret on `at`; the markdown after, and the text under the
   *  caret (it must ride along with its block). */
  const move = (source: string, at: string, dir: 1 | -1, head?: string) => {
    const state = stateOf(source, at, head);
    const tr = moveBlockTr(state, dir);
    if (!tr) return null;
    const next = state.apply(tr);
    const $h = next.selection.$head;
    const offset = state.selection.$head.parentOffset;
    return {
      md: md(next.doc),
      line: $h.parent.textContent,
      offset: $h.parentOffset,
      kept: offset === $h.parentOffset,
    };
  };

  it("swaps top-level blocks, the caret riding along", () => {
    const r = move("one\n\ntwo\n\nthree", "two", -1)!;
    expect(r.md).toBe("two\n\none\n\nthree");
    expect(r.line).toBe("two");
    expect(r.kept).toBe(true);
    expect(move("one\n\ntwo\n\nthree", "two", 1)!.md).toBe("one\n\nthree\n\ntwo");
  });

  it("keeps the caret's offset inside the block", () => {
    const state = stateOf("alpha\n\nbravo", "bravo");
    const at = TextSelection.create(state.doc, state.selection.from + 3);
    const tr = moveBlockTr(state.apply(state.tr.setSelection(at)), -1)!;
    expect(tr.selection.$head.parent.textContent).toBe("bravo");
    expect(tr.selection.$head.parentOffset).toBe(3);
  });

  it("is null at either edge", () => {
    expect(move("one\n\ntwo", "one", -1)).toBeNull();
    expect(move("one\n\ntwo", "two", 1)).toBeNull();
  });

  it("moves a list item within its list, never out of it", () => {
    expect(move("- a\n- b\n- c", "b", -1)!.md).toBe("- b\n- a\n- c");
    expect(move("- a\n- b\n- c", "c", 1)).toBeNull();
    // a nested item moves among its own siblings
    expect(move("- a\n  - x\n  - y\n- b", "y", -1)!.md).toBe("- a\n  - y\n  - x\n- b");
    expect(move("- a\n  - x\n- b", "x", -1)).toBeNull();
    // an item carries its children
    expect(move("- a\n  - x\n- b", "a", 1)!.md).toBe("- b\n- a\n  - x");
  });

  it("moves task items", () => {
    expect(move("- [ ] a\n- [x] b", "b", -1)!.md).toBe("- [x] b\n- [ ] a");
  });

  it("moves a quote or callout whole, from a caret inside it", () => {
    expect(move("> q1\n>\n> q2\n\nafter", "q2", 1)!.md).toBe("after\n\n> q1\n>\n> q2");
    expect(move("before\n\n> [!TIP]\n> hint", "hint", -1)!.md).toBe("> [!TIP]\n> hint\n\nbefore");
  });

  it("moves a code block whole, not the caret's source line", () => {
    const r = move("intro\n\n```\nline 1\nline 2\n```", "line 2", -1)!;
    expect(r.md).toBe("```\nline 1\nline 2\n```\n\nintro");
    expect(r.line).toBe("line 1\nline 2");
  });

  it("moves table rows among the body rows only", () => {
    const table = "| h |\n| --- |\n| a |\n| b |";
    const down = move(table, "a", 1)!;
    expect(down.md.split("\n").map((l) => l.trim().replace(/ +/g, " "))).toEqual([
      "| h |",
      "| --- |",
      "| b |",
      "| a |",
    ]);
    expect(down.line).toBe("a");
    // the header row stays first: no row moves into or out of it
    expect(move(table, "a", -1)).toBeNull();
    expect(move(table, "h", 1)).toBeNull();
  });

  it("a range over several siblings moves them together", () => {
    const r = move("one\n\ntwo\n\nthree\n\nfour", "two", 1, "three")!;
    expect(r.md).toBe("one\n\nfour\n\ntwo\n\nthree");
  });

  it("a node-selected top-level block moves", () => {
    const doc = docOf("one\n\n---\n\ntwo");
    const hrPos = doc.child(0).nodeSize;
    const state = EditorState.create({ doc, selection: NodeSelection.create(doc, hrPos) });
    const tr = moveBlockTr(state, -1)!;
    const next = state.apply(tr);
    expect(md(next.doc)).toBe("---\n\none\n\ntwo");
    expect(next.selection).toBeInstanceOf(NodeSelection);
    expect((next.selection as NodeSelection).node.type.name).toBe("horizontalRule");
  });
});

describe("duplicate and delete block", () => {
  /** Run `op` from a caret on `at` (or the given state); the markdown after,
   *  which must reopen as itself, and the caret's line. */
  const after = (state: EditorState, op: (s: EditorState) => Transaction | null) => {
    const tr = op(state);
    if (!tr) return null;
    const next = state.apply(tr);
    next.doc.check();
    expect(docOf(md(next.doc)).toJSON()).toEqual(next.doc.toJSON());
    return { md: md(next.doc), line: next.selection.$head.parent.textContent };
  };

  it("duplicates the caret's block below it, the caret moving onto the copy", () => {
    expect(after(stateOf("one\n\ntwo", "one"), duplicateBlockTr)).toEqual({
      md: "one\n\none\n\ntwo",
      line: "one",
    });
    const r = after(stateOf("- a\n- b\n\nafter", "a"), duplicateBlockTr)!;
    expect(r.md).toBe("- a\n- a\n- b\n\nafter");
    // an item carries its children
    expect(after(stateOf("- a\n  - x\n- b", "a"), duplicateBlockTr)!.md).toBe(
      "- a\n  - x\n- a\n  - x\n- b",
    );
    expect(after(stateOf("> [!TIP]\n> hint", "hint"), duplicateBlockTr)!.md).toBe(
      "> [!TIP]\n> hint\n\n> [!TIP]\n> hint",
    );
  });

  it("the copy's caret is on the copy, not the original", () => {
    const state = stateOf("one\n\ntwo", "one");
    const next = state.apply(duplicateBlockTr(state)!);
    expect(next.selection.$head.index(0)).toBe(1);
  });

  it("a node-selected top-level list duplicates into the same list", () => {
    const doc = docOf("- a\n- b\n\nafter");
    const state = EditorState.create({ doc, selection: NodeSelection.create(doc, 0) });
    expect(after(state, duplicateBlockTr)!.md).toBe("- a\n- b\n- a\n- b\n\nafter");
  });

  it("duplicates a table body row", () => {
    const r = after(stateOf("| h |\n| --- |\n| a |", "a"), duplicateBlockTr)!;
    expect(r.md.split("\n").map((l) => l.replace(/ +/g, " "))).toEqual([
      "| h |",
      "| --- |",
      "| a |",
      "| a |",
    ]);
  });

  it("deletes the caret's block, the caret landing on the next one", () => {
    expect(after(stateOf("one\n\ntwo\n\nthree", "two"), deleteBlockTr)).toEqual({
      md: "one\n\nthree",
      line: "three",
    });
    expect(after(stateOf("one\n\ntwo", "two"), deleteBlockTr)).toEqual({ md: "one", line: "one" });
    expect(after(stateOf("- a\n- b\n- c", "b"), deleteBlockTr)!.md).toBe("- a\n- c");
  });

  it("the sole item takes its list along, the last block leaves an empty note", () => {
    expect(after(stateOf("before\n\n- a\n\nafter", "a"), deleteBlockTr)!.md).toBe(
      "before\n\nafter",
    );
    // (an empty note saves as "", which reopens as the same empty note)
    const only = stateOf("only", "only");
    const next = only.apply(deleteBlockTr(only)!);
    expect(next.doc.toJSON()).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    expect(md(next.doc)).toBe("");
  });

  it("never duplicates a table's header row; a body row duplicates", () => {
    expect(duplicateBlockTr(stateOf("| h |\n| --- |\n| a |", "h"))).toBeNull();
    const r = after(stateOf("| h |\n| --- |\n| a |", "a"), duplicateBlockTr)!;
    expect(r.md).toBe("| h   |\n| --- |\n| a   |\n| a   |");
  });

  it("never deletes a table's header row", () => {
    expect(deleteBlockTr(stateOf("| h |\n| --- |\n| a |", "h"))).toBeNull();
    const r = after(stateOf("| h |\n| --- |\n| a |\n| b |", "a"), deleteBlockTr)!;
    expect(r.md).not.toContain("| a |");
  });

  it("a node-selected block deletes", () => {
    const doc = docOf("one\n\n---\n\ntwo");
    const state = EditorState.create({
      doc,
      selection: NodeSelection.create(doc, doc.child(0).nodeSize),
    });
    expect(after(state, deleteBlockTr)).toEqual({ md: "one\n\ntwo", line: "two" });
  });
});

describe("table ops", () => {
  const table = "| h1 | h2 |\n| --- | --- |\n| a | b |\n| c | d |";
  /** Apply a prosemirror-tables command; the result must reopen as itself. */
  const apply = (state: EditorState, cmd: Command): PMNode => {
    let out: PMNode | null = null;
    expect(cmd(state, (tr) => (out = state.apply(tr).doc))).toBe(true);
    const doc = out!;
    expect(docOf(md(doc)).eq(doc)).toBe(true);
    return doc;
  };

  it("knows the header row", () => {
    expect(inHeaderRow(stateOf(table, "h2"))).toBe(true);
    expect(inHeaderRow(stateOf(table, "c"))).toBe(false);
    expect(inHeaderRow(stateOf("text", "text"))).toBe(false);
  });

  it("a row above a body row and a column left round-trip", () => {
    const rows = apply(stateOf(table, "c"), addRowBefore).firstChild!;
    expect(rows.childCount).toBe(4);
    expect(rows.child(2).textContent).toBe("");
    expect(rows.child(3).textContent).toBe("cd");
    const cols = apply(stateOf(table, "h1"), addColumnBefore).firstChild!;
    expect(cols.child(0).childCount).toBe(3);
    expect(cols.child(0).child(0).type.name).toBe("tableHeader");
    expect(cols.child(1).child(0).type.name).toBe("tableCell");
  });
});

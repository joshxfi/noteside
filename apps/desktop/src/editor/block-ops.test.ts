// Block ops over REAL ProseMirror state from the app's schema: markdown in,
// the op's transaction applied, markdown out — the same loop exec.test.ts
// runs for vim.
import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node as PMNode } from "@tiptap/pm/model";
import { type Command, EditorState, TextSelection } from "@tiptap/pm/state";
import { addColumnBefore, addRowBefore } from "@tiptap/pm/tables";
import { inHeaderRow, toggleTaskTr } from "./block-ops";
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

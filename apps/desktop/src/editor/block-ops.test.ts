// Block ops over REAL ProseMirror state from the app's schema: markdown in,
// the op's transaction applied, markdown out — the same loop exec.test.ts
// runs for vim.
import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node as PMNode } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { toggleTaskTr } from "./block-ops";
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

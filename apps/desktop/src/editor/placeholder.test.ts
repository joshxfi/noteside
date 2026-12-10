// The empty-line hint: which block gets it, and when it goes away.
import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { DecorationSet } from "@tiptap/pm/view";
import { markdownExtensions, privateMarked } from "./extensions";
import { placeholderPlugin } from "./placeholder";

const exts = markdownExtensions();
const schema = getSchema(exts);
const manager = new MarkdownManager({ marked: privateMarked(), extensions: exts });

function stateAt(json: object, pos: number) {
  const doc = schema.nodeFromJSON(json);
  const plugin = placeholderPlugin();
  const state = EditorState.create({
    doc,
    plugins: [plugin],
    selection: TextSelection.create(doc, pos),
  });
  return { state, plugin };
}

const hints = (state: EditorState, plugin: ReturnType<typeof placeholderPlugin>) => {
  const set = plugin.props.decorations!.call(plugin, state) as DecorationSet;
  return set
    .find()
    .map((d) => (d as unknown as { type: { attrs: Record<string, string> } }).type.attrs);
};

const heading = (text?: string) => ({
  type: "heading",
  attrs: { level: 1 },
  content: text ? [{ type: "text", text }] : [],
});
const para = (text?: string) => ({
  type: "paragraph",
  content: text ? [{ type: "text", text }] : [],
});

describe("placeholder", () => {
  it("hints the slash menu on the caret's empty paragraph", () => {
    const { state, plugin } = stateAt({ type: "doc", content: [para("a"), para()] }, 4);
    expect(hints(state, plugin)).toEqual([
      { class: "is-empty", "data-placeholder": "Type / for blocks" },
    ]);
  });

  it("an empty first heading reads Title; a later one reads Heading", () => {
    const first = stateAt({ type: "doc", content: [heading(), para("x")] }, 1);
    expect(hints(first.state, first.plugin)[0]["data-placeholder"]).toBe("Title");
    const later = stateAt({ type: "doc", content: [para("x"), heading()] }, 4);
    expect(hints(later.state, later.plugin)[0]["data-placeholder"]).toBe("Heading");
  });

  it("no hint on a non-empty line, a nested line, or a code block", () => {
    const filled = stateAt({ type: "doc", content: [para("abc")] }, 2);
    expect(hints(filled.state, filled.plugin)).toEqual([]);
    const doc = schema.nodeFromJSON(manager.parse("- a\n- \n\n```\n```"));
    const plugin = placeholderPlugin();
    let state = EditorState.create({ doc, plugins: [plugin] });
    // every position: only depth-1 paragraphs/headings may ever be hinted
    for (let pos = 1; pos < doc.content.size; pos++) {
      const $pos = doc.resolve(pos);
      if (!$pos.parent.isTextblock) continue;
      state = state.apply(state.tr.setSelection(TextSelection.create(doc, pos)));
      expect(hints(state, plugin)).toEqual([]);
    }
  });

  it("typing into the hinted line removes the hint", () => {
    const { state, plugin } = stateAt({ type: "doc", content: [para()] }, 1);
    expect(hints(state, plugin)).toHaveLength(1);
    expect(hints(state.apply(state.tr.insertText("x")), plugin)).toEqual([]);
  });
});

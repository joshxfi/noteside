// placeholder.ts — the hint on the caret's empty line: "Type / for blocks" on
// an empty paragraph, "Title" on an empty first heading. One node decoration
// on the caret's top-level block, rebuilt only when that block changes (the
// active-block.ts pattern), so every transaction costs O(1).
//
// Not @tiptap/extensions' Placeholder: its fast path still reads
// `editor.isEmpty`, which walks every top-level block on each view update, and
// it decorates any empty textblock, code blocks included. A node decoration on
// a NodeView block recreates the NodeView (see active-block.ts).
//
// The text is CSS-generated from data-placeholder (styles.css, "editor:
// blocks"), so it never enters the document. Vim normal mode hides the slash
// hint there too, since `/` searches in normal mode.
import { Extension } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

interface PlaceholderState {
  from: number;
  set: DecorationSet;
}

const key = new PluginKey<PlaceholderState>("nsPlaceholder");
const NONE: PlaceholderState = { from: -1, set: DecorationSet.empty };

/** The hint for an empty top-level block at `pos`, or null for none. */
export function placeholderText(typeName: string, pos: number): string | null {
  if (typeName === "paragraph") return "Type / for blocks";
  if (typeName === "heading") return pos === 0 ? "Title" : "Heading";
  return null;
}

function compute(state: EditorState): PlaceholderState {
  const sel = state.selection;
  if (!sel.empty) return NONE;
  const $head = sel.$head;
  if ($head.depth !== 1) return NONE;
  const node = $head.parent;
  if (node.content.size !== 0) return NONE;
  const from = $head.before(1);
  const text = placeholderText(node.type.name, from);
  if (text === null) return NONE;
  return {
    from,
    set: DecorationSet.create(state.doc, [
      Decoration.node(from, from + node.nodeSize, {
        class: "is-empty",
        "data-placeholder": text,
      }),
    ]),
  };
}

export function placeholderPlugin(): Plugin<PlaceholderState> {
  return new Plugin<PlaceholderState>({
    key,
    state: {
      init: (_cfg, state) => compute(state),
      apply(tr, prev, _old, state) {
        if (!tr.docChanged && !tr.selectionSet) return prev;
        const next = compute(state);
        // the same empty block, unmoved doc: keep the set (no redraw)
        if (!tr.docChanged && next.from === prev.from) return prev;
        return next;
      },
    },
    props: {
      decorations(state) {
        return key.getState(state)?.set;
      },
    },
  });
}

export const Placeholder = Extension.create({
  name: "nsPlaceholder",
  addProseMirrorPlugins() {
    return [placeholderPlugin()];
  },
});

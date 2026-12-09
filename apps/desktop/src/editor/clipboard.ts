// clipboard.ts — the markdown-aware clipboard (pure logic in
// markdown-paste.ts). Paste parses markdown-looking text/plain with the
// editor's own MarkdownManager (the same private marked instance a note open
// uses); copy writes block selections to text/plain as markdown.
//
// Paste runs in handlePaste, not as a clipboardTextParser result: ProseMirror
// max-opens a parser's slice, which merges the first pasted block into the
// caret's paragraph (`# Title` pasted after "hello" read "helloTitle"). The
// parser prop is still where the shift-paste flag arrives, so it records the
// text and the flag and declines; handlePaste then decides.
//
// Priority 1200 puts these props ahead of Tiptap's core clipboardTextSerializer
// (100) and the link mark's paste handler (1000): ProseMirror asks plugins in
// order and the first answer wins. Declining (null / false / "") falls through
// to them unchanged.
import { Extension } from "@tiptap/core";
import type { Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import {
  looksLikeMarkdown,
  markdownClipboardText,
  markdownPasteTr,
  pasteBody,
} from "./markdown-paste";

export const MarkdownClipboard = Extension.create({
  name: "nsMarkdownClipboard",
  priority: 1200,

  addProseMirrorPlugins() {
    const editor = this.editor;
    let pending: { text: string; plain: boolean } | null = null;
    return [
      new Plugin({
        key: new PluginKey("nsMarkdownClipboard"),
        props: {
          // Called only for a text paste outside code (no text/html, or a
          // shift-paste); a drop calls it too, hence the text match below.
          clipboardTextParser(text, _$context, plain) {
            pending = { text, plain };
            // Declining: ProseMirror falls back to its own text parse.
            return null as unknown as Slice;
          },
          handlePaste(view, event) {
            const p = pending;
            pending = null;
            const data = event.clipboardData;
            if (!p || p.plain || !data || data.getData("text/html")) return false;
            if (data.getData("text/plain") !== p.text) return false;
            const $from = view.state.selection.$from;
            if ($from.parent.type.spec.code) return false;
            // GFM cells hold inline content only; a pasted list can't save.
            for (let d = $from.depth; d > 0; d--) {
              const name = $from.node(d).type.name;
              if (name === "tableCell" || name === "tableHeader") return false;
            }
            const body = pasteBody(p.text);
            if (!looksLikeMarkdown(body)) return false;
            let content;
            try {
              const json = editor.storage.markdown.manager.parse(body);
              content = view.state.schema.nodeFromJSON(json).content;
            } catch {
              return false;
            }
            if (!content.size) return false;
            // No `uiEvent: "paste"` meta: it runs Tiptap's paste rules over
            // the inserted text, which would re-read a literal `**` the
            // parser just unescaped as bold.
            view.dispatch(markdownPasteTr(view.state, content).setMeta("paste", true));
            return true;
          },
          clipboardTextSerializer(slice) {
            const manager = editor.storage.markdown.manager;
            return markdownClipboardText(slice, (doc) => manager.serialize(doc)) ?? "";
          },
        },
      }),
    ];
  },
});

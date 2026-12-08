// source-blocks.ts — verbatim preservation for markdown Noteside doesn't
// model, on the raw-HTML precedent (html-passthrough.ts): hold the source,
// show it as a read-only source chip (text, never rendered), write it back
// byte-identically. Preservation nodes, not features.
//
// - RefDefinition: a link reference definition (`[r]: https://…`), including
//   the `[//]: # (comment)` idiom. marked consumes these into its link table
//   and the doc never saw them, so every one was deleted on the first save.
//   Definitions that ARE used still resolve their links (marked records them
//   before any inline parse), so those links are written inline AND the
//   definition is kept. marked drops a definition whose label repeats an
//   earlier one (no token at all), so such duplicates are still lost.
import { Node } from "@tiptap/core";

export const RefDefinition = Node.create({
  name: "refDefinition",
  group: "block",
  atom: true,
  defining: true,

  addAttributes() {
    return { content: { default: "" } };
  },

  parseHTML() {
    // In-app clipboard round-trip only; disk content never goes through this.
    return [
      {
        tag: "pre[data-ns-ref-def]",
        getAttrs: (el) => ({ content: (el as HTMLElement).textContent ?? "" }),
      },
    ];
  },

  renderHTML({ node }) {
    return ["pre", { "data-ns-ref-def": "", class: "av-htmlblock" }, node.attrs.content as string];
  },

  markdownTokenName: "def",

  parseMarkdown(token) {
    const raw = String(token.raw ?? "");
    if (!raw.trim()) return [];
    return { type: "refDefinition", attrs: { content: raw.replace(/\n+$/, "") } };
  },

  renderMarkdown(node) {
    return (node.attrs?.content as string) ?? "";
  },
});

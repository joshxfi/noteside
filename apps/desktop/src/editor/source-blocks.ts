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
// - FootnoteDefinition + FootnoteRef: GFM footnotes. Without them `[^a]`
//   resolved through marked's link table as a link (`Text[^a](def)`) and the
//   definition line was consumed; a multi-word definition was escaped to
//   `\[^1\]: …`. The definition is a source chip (its line plus indented
//   continuation lines); the reference is an inline atom written `[^label]`.
//   No numbering or back-links: preservation only.
import { Node } from "@tiptap/core";

// A footnote definition's first line; its continuation lines are indented 2+.
const FOOTNOTE_DEF = /^\[\^[^\]\s]+\]:/;
const CONTINUATION = /^ {2,}\S/;
// `[^label]`, unless it is the text of a link (`[^a](url)`, `[^a][ref]`).
const FOOTNOTE_REF = /^\[\^([^\]\s]+)\](?![([])/;

/** The footnote definition at the start of `src`: its first line, then
 *  every line indented 2+ spaces, and blank lines only BETWEEN such lines.
 *  Reads line by line and stops at the first line that can't belong, so a
 *  call costs the definition's own length, never the rest of the note. */
export function matchFootnoteDefinition(src: string): string | undefined {
  if (!FOOTNOTE_DEF.test(src)) return undefined;
  let end = src.indexOf("\n");
  if (end < 0) return src;
  for (;;) {
    // skip a blank run, then require an indented line after it
    let s = end + 1;
    let e = s;
    for (;;) {
      e = src.indexOf("\n", s);
      const line = src.slice(s, e < 0 ? src.length : e);
      if (line.trim() !== "" || e < 0) {
        if (!CONTINUATION.test(line)) return src.slice(0, end + 1);
        break;
      }
      s = e + 1;
    }
    if (e < 0) return src;
    end = e;
  }
}

export const FootnoteDefinition = Node.create({
  name: "footnoteDefinition",
  group: "block",
  atom: true,
  defining: true,

  addAttributes() {
    return { content: { default: "" } };
  },

  parseHTML() {
    return [
      {
        tag: "pre[data-ns-footnote-def]",
        getAttrs: (el) => ({ content: (el as HTMLElement).textContent ?? "" }),
      },
    ];
  },

  renderHTML({ node }) {
    return [
      "pre",
      { "data-ns-footnote-def": "", class: "av-htmlblock" },
      node.attrs.content as string,
    ];
  },

  markdownTokenizer: {
    name: "footnoteDefinition",
    level: "block",
    // A block start() is handed the rest of the note once per paragraph (see
    // tokenizer-bounds.ts), so this one only looks at position 0: a
    // definition opens its own block (after a blank line or another block)
    // and never interrupts a paragraph. It must exist: left unset,
    // @tiptap/markdown generates one that builds a fresh marked Lexer per
    // call, which rebinds the shared tokenizer's lexer and empties every
    // paragraph's inline content.
    start: (src: string) => (FOOTNOTE_DEF.test(src) ? 0 : -1),
    tokenize(src) {
      const raw = matchFootnoteDefinition(src);
      return raw ? { type: "footnoteDefinition", raw } : undefined;
    },
  },

  parseMarkdown(token) {
    const raw = String(token.raw ?? "");
    return { type: "footnoteDefinition", attrs: { content: raw.replace(/\n+$/, "") } };
  },

  renderMarkdown(node) {
    return (node.attrs?.content as string) ?? "";
  },
});

export const FootnoteRef = Node.create({
  name: "footnoteRef",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return { label: { default: "" } };
  },

  parseHTML() {
    return [
      {
        tag: "sup[data-ns-fnref]",
        getAttrs: (el) => ({ label: (el as HTMLElement).getAttribute("data-ns-fnref") ?? "" }),
      },
    ];
  },

  renderHTML({ node }) {
    const label = node.attrs.label as string;
    return ["sup", { "data-ns-fnref": label, class: "av-fnref" }, `[^${label}]`];
  },

  markdownTokenizer: {
    name: "footnoteRef",
    level: "inline",
    start: (src: string) => src.indexOf("[^"),
    tokenize(src) {
      const m = FOOTNOTE_REF.exec(src);
      return m ? { type: "footnoteRef", raw: m[0], label: m[1] } : undefined;
    },
  },

  parseMarkdown(token) {
    return { type: "footnoteRef", attrs: { label: String(token.label ?? "") } };
  },

  renderMarkdown(node) {
    return `[^${(node.attrs?.label as string) ?? ""}]`;
  },
});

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

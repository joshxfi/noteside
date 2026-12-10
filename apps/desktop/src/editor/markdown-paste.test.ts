// The markdown-aware clipboard over REAL ProseMirror state from the app's
// schema: the detection heuristic, where pasted blocks land, and what a copy
// writes to text/plain.
import { describe, expect, it } from "vitest";
import { getSchema, type JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node as PMNode } from "@tiptap/pm/model";
import { AllSelection, EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { markdownExtensions, privateMarked } from "./extensions";
import {
  isInlineSlice,
  looksLikeMarkdown,
  markdownClipboardText,
  markdownPasteTr,
  pasteBody,
} from "./markdown-paste";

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

describe("looksLikeMarkdown", () => {
  it.each([
    ["# Title", "a lone heading"],
    ["- item", "a lone bullet"],
    ["- [ ] buy milk", "a lone task"],
    ["# Title\n\nSome text.", "a heading set apart"],
    ["# Title\n- a", "a heading with a list"],
    ["- one\n- two", "two bullets"],
    ["1. one\n2. two", "two numbered items"],
    ["Intro:\n\n* a\n* b\n\nOutro.", "a list inside prose"],
    ["```js\nconst a = 1;\n```", "a closed fence"],
    ["| a | b |\n| --- | --- |\n| 1 | 2 |", "a table"],
    ["> quoted\n> reply", "a two-line quote"],
    ["text\n- [x] done", "a task under text"],
    ["# Title\r\n\r\n- a\r\n- b", "CRLF endings"],
  ])("yes: %j (%s)", (text) => {
    expect(looksLikeMarkdown(text)).toBe(true);
  });

  it.each([
    ["just a sentence", "prose"],
    ["Two lines\nof prose.", "multi-line prose"],
    ["#tag and more", "a hashtag"],
    ["1. one", "a lone numbered line"],
    ["2024. A good year.", "a year opening a sentence"],
    ["> npm install", "a lone quote / prompt"],
    ["Thanks,\n- Josh", "a dash signature"],
    ["# install deps\nnpm i\n# start\nnpm run dev", "a shell snippet with comments"],
    ["#!/bin/bash\n# Setup\n\necho hi", "a script"],
    ["--- a/x.md\n+++ b/x.md\n@@ -1,2 +1,2 @@\n- old\n+ new", "a diff"],
    ["```js\nunclosed", "an unclosed fence"],
    ["https://example.com", "a URL"],
    ["**bold** and [link](https://x.y)", "inline markdown only"],
    ["", "nothing"],
    ["\n\n", "blank lines"],
  ])("no: %j (%s)", (text) => {
    expect(looksLikeMarkdown(text)).toBe(false);
  });
});

describe("pasteBody", () => {
  it("drops a YAML frontmatter block", () => {
    expect(pasteBody("---\ntitle: x\n---\n# Hi")).toBe("# Hi");
  });
  it("keeps a fenced block with no key lines (two rules around a paragraph)", () => {
    expect(pasteBody("---\nSection\n---\n- a")).toBe("---\nSection\n---\n- a");
  });
  it("normalizes CRLF", () => {
    expect(pasteBody("- a\r\n- b")).toBe("- a\n- b");
  });
});

describe("markdownPasteTr", () => {
  const paste = (src: string, at: (d: PMNode) => number, text: string, head?: number) => {
    const doc = docOf(src);
    const a = at(doc);
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, a, head ?? a),
    });
    const tr = markdownPasteTr(state, docOf(text).content);
    return md(tr.doc);
  };

  it("replaces an empty paragraph with the pasted blocks", () => {
    // the empty paragraph between "a" and "b" sits at position 3
    expect(paste("a\n\n\n\nb", () => 4, "# Title\n\n- one\n- two")).toBe(
      "a\n\n# Title\n\n- one\n- two\n\nb",
    );
  });

  it("splits a paragraph around the blocks, keeping a heading a heading", () => {
    expect(paste("hello world", (d) => posOf(d, " world"), "# T\n\ntext")).toBe(
      "hello\n\n# T\n\ntext\n\n world",
    );
    expect(paste("hello world", (d) => posOf(d, "world", 5), "## H")).toBe("hello world\n\n## H");
  });

  it("joins a list as sibling items when pasted into an item", () => {
    expect(paste("- aa\n- bb", (d) => posOf(d, "aa", 2), "- one\n- two")).toBe(
      "- aa\n- one\n- two\n- bb",
    );
  });

  it("replaces an empty item, and goes in front at an item's start", () => {
    const empty = docOf("- aa\n-\n- bb");
    let emptyPos = -1;
    empty.descendants((n, pos) => {
      if (n.type.name === "paragraph" && n.content.size === 0) emptyPos = pos + 1;
    });
    expect(paste("- aa\n-\n- bb", () => emptyPos, "- one\n- two")).toBe("- aa\n- one\n- two\n- bb");
    expect(paste("- aa\n- bb", (d) => posOf(d, "aa"), "- one\n- two")).toBe(
      "- one\n- two\n- aa\n- bb",
    );
  });

  it("a task list pasted into a bullet item nests rather than mixing item types", () => {
    expect(paste("- aa", (d) => posOf(d, "aa", 2), "- [ ] t")).toBe("- aa\n  - [ ] t");
  });

  it("replaces a ranged selection", () => {
    const doc = docOf("pick me");
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 8) });
    expect(md(markdownPasteTr(state, docOf("- x\n- y").content).doc)).toBe("- x\n- y");
  });
});

describe("copy", () => {
  const serialize = (doc: JSONContent) => manager.serialize(doc);
  const copy = (src: string, from: (d: PMNode) => number, to: (d: PMNode) => number) => {
    const doc = docOf(src);
    const sel = TextSelection.create(doc, from(doc), to(doc));
    return markdownClipboardText(sel.content(), serialize);
  };

  it("a list keeps its markers", () => {
    expect(
      copy(
        "- one\n- two\n- three",
        (d) => posOf(d, "one"),
        (d) => posOf(d, "two", 3),
      ),
    ).toBe("- one\n- two");
  });

  it("a heading and its paragraph copy as markdown", () => {
    const doc = docOf("# Title\n\nBody text");
    const all = new AllSelection(doc);
    expect(markdownClipboardText(all.content(), serialize)).toBe("# Title\n\nBody text");
  });

  it("text inside one block stays plain (no markers, no escapes)", () => {
    const src = "# A heading\n\n- 1. not a list";
    expect(
      copy(
        src,
        (d) => posOf(d, "heading"),
        (d) => posOf(d, "heading", 7),
      ),
    ).toBeNull();
    expect(
      copy(
        src,
        (d) => posOf(d, "1."),
        (d) => posOf(d, "list", 4),
      ),
    ).toBeNull();
  });

  it("plain paragraphs stay plain", () => {
    expect(
      copy(
        "Price $5\n\nand *stars*",
        (d) => posOf(d, "Price"),
        (d) => posOf(d, "and", 3),
      ),
    ).toBeNull();
  });

  it("a whole block picked as a node copies as markdown", () => {
    const doc = docOf("para\n\n## Sub");
    const sel = NodeSelection.create(doc, doc.child(0).nodeSize);
    expect(isInlineSlice(sel.content())).toBe(false);
    expect(markdownClipboardText(sel.content(), serialize)).toBe("## Sub");
  });
});

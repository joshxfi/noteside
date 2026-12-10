// math-code-edit.test.ts — editing a math node's LaTeX (math-editor.ts) and a
// code block's language (code-lang-picker.ts) must save as the markdown a
// reader expects, and reopen as the same doc. Each case drives the SAME
// function the popovers call, on a headless Editor over buildExtensions().
import { describe, expect, it } from "vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import type { MarkdownManager } from "@tiptap/markdown";
import { GapCursor } from "@tiptap/pm/gapcursor";
import { TextSelection } from "@tiptap/pm/state";
import { buildExtensions } from "./extensions";
import {
  applyMath,
  latexProblem,
  mathAt,
  type MathKind,
  newMathTarget,
  normalizeLatex,
} from "./math-editor";
import { codeBlockAt, filterLanguages, PLAIN_TEXT, setCodeLanguage } from "./code-lang-picker";
import { CODE_LANGUAGES } from "./code-block";

const editor = new Editor({
  element: null,
  extensions: buildExtensions({
    chords: { getOverrides: () => undefined, dispatch: () => {} },
    getTabWidth: () => 2,
    vim: null,
  }),
  content: { type: "doc", content: [{ type: "paragraph" }] },
});
const schema = editor.schema;
const manager = editor.storage.markdown.manager as MarkdownManager;
const parse = (md: string): JSONContent => schema.nodeFromJSON(manager.parse(md)).toJSON();
const saved = () => manager.serialize(editor.getJSON());
const load = (content: string | JSONContent) => {
  editor.commands.setContent(typeof content === "string" ? parse(content) : content);
};
/** What the editor holds survives a save + reopen. */
const survives = () => expect(parse(saved())).toEqual(editor.getJSON());
const posOf = (type: string): number => {
  let at = -1;
  editor.state.doc.descendants((n, pos) => {
    if (at < 0 && n.type.name === type) at = pos;
    return at < 0;
  });
  return at;
};
const existing = (kind: MathKind) => ({ pos: posOf(kind), kind, isNew: false });

describe("editing math saves $…$ and $$…$$", () => {
  it("a block math edit writes the new LaTeX between $$ fences", () => {
    load("Intro\n\n$$\nx\n$$\n\nAfter");
    expect(applyMath(editor, existing("blockMath"), "  \\frac{a}{b}\n+ c  ")).toBe(true);
    expect(saved()).toBe("Intro\n\n$$\n\\frac{a}{b}\n+ c\n$$\n\nAfter");
    survives();
    // the caret lands at the start of the block after
    const sel = editor.state.selection;
    expect(sel).toBeInstanceOf(TextSelection);
    expect(sel.$head.parent.textContent).toBe("After");
    expect(sel.$head.parentOffset).toBe(0);
  });

  it("an inline math edit writes $…$ and puts the caret after it", () => {
    load("Area $x$ here");
    const target = existing("inlineMath");
    expect(applyMath(editor, target, "\\pi r^2")).toBe(true);
    expect(saved()).toBe("Area $\\pi r^2$ here");
    survives();
    expect(editor.state.selection.from).toBe(target.pos + 1);
  });

  it("inline LaTeX is one line, so a pasted newline can't split the paragraph", () => {
    load("Sum $x$ ok");
    applyMath(editor, existing("inlineMath"), "a +\n\n b");
    expect(saved()).toBe("Sum $a + b$ ok");
    survives();
  });

  it("applying empty LaTeX removes the node", () => {
    load("Before $x$ after\n\n$$\ny\n$$\n\nEnd");
    applyMath(editor, existing("inlineMath"), "  ");
    applyMath(editor, existing("blockMath"), "\n");
    expect(saved()).toBe("Before  after\n\nEnd");
  });

  it("refuses LaTeX with a $, which would end the math on disk", () => {
    load("Area $x$ here");
    const before = editor.state.doc;
    expect(latexProblem("a\\$b")).not.toBeNull();
    expect(applyMath(editor, existing("inlineMath"), "a\\$b")).toBe(false);
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it("a blank line inside block LaTeX survives a save", () => {
    load("$$\nx\n$$");
    applyMath(editor, existing("blockMath"), "a\n\nb");
    expect(saved()).toBe("$$\na\n\nb\n$$");
    survives();
  });

  it("block math as the last block leaves a gap cursor after it", () => {
    load("Intro\n\n$$\nx\n$$");
    const pos = posOf("blockMath");
    applyMath(editor, existing("blockMath"), "y");
    const sel = editor.state.selection;
    expect(sel).toBeInstanceOf(GapCursor);
    expect(sel.from).toBe(pos + editor.state.doc.nodeAt(pos)!.nodeSize);
    survives();
  });

  it("block math before a table leaves a gap cursor between them", () => {
    load("$$\nx\n$$\n\n| a |\n| - |\n| b |");
    const pos = posOf("blockMath");
    applyMath(editor, existing("blockMath"), "y");
    expect(editor.state.selection).toBeInstanceOf(GapCursor);
    expect(editor.state.selection.from).toBe(pos + editor.state.doc.nodeAt(pos)!.nodeSize);
    expect(saved()).toMatch(/^\$\$\ny\n\$\$\n\n/);
    survives();
  });

  it("an unchanged edit leaves the doc alone", () => {
    load("Area $x$ here");
    const before = editor.state.doc;
    expect(applyMath(editor, existing("inlineMath"), " x ")).toBe(true);
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it("new block math on an empty last line goes above it, keeping the line", () => {
    load({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "T" }] },
        { type: "paragraph" },
      ],
    });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    const target = newMathTarget(editor.state, "blockMath");
    expect(applyMath(editor, target, "y")).toBe(true);
    expect(saved()).toContain("# T\n\n$$\ny\n$$");
    expect(editor.state.doc.lastChild?.type.name).toBe("paragraph");
    expect(editor.state.selection.$head.parent.type.name).toBe("paragraph");
    survives();
  });

  it("new inline math lands at the caret", () => {
    load("ab");
    editor.commands.setTextSelection(2);
    const target = newMathTarget(editor.state, "inlineMath");
    applyMath(editor, target, "z");
    expect(saved()).toBe("a$z$b");
    expect(editor.state.selection.from).toBe(3);
    survives();
  });

  it("cancelling a new math node changes nothing", () => {
    load("ab");
    editor.commands.setTextSelection(2);
    const before = editor.state.doc;
    expect(applyMath(editor, newMathTarget(editor.state, "blockMath"), "")).toBe(true);
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it("finds the math on or beside the caret", () => {
    load("a $x$ b\n\n$$\ny\n$$\n\nnext");
    const inline = posOf("inlineMath");
    editor.commands.setTextSelection(inline); // just before it
    expect(mathAt(editor.state)).toMatchObject({ pos: inline, kind: "inlineMath" });
    editor.commands.setTextSelection(inline + 1); // just after it
    expect(mathAt(editor.state)).toMatchObject({ pos: inline, kind: "inlineMath" });
    const block = posOf("blockMath");
    const nextStart = block + editor.state.doc.nodeAt(block)!.nodeSize + 1;
    editor.commands.setTextSelection(nextStart);
    expect(mathAt(editor.state)).toMatchObject({ pos: block, kind: "blockMath" });
    editor.commands.setTextSelection(nextStart + 2); // inside "next"
    expect(mathAt(editor.state)).toBeNull();
  });

  it("normalizes block LaTeX the way its tokenizer reads it", () => {
    expect(normalizeLatex("blockMath", "\n a \n b \n")).toBe("a \n b");
    expect(normalizeLatex("inlineMath", " a\n b ")).toBe("a b");
  });
});

describe("setting a code block's language saves the fence info string", () => {
  const md = "```ts\nconst a = 1;\n```";

  it("a new language replaces the info string", () => {
    load(md);
    expect(setCodeLanguage(editor, posOf("codeBlock"), "python")).toBe(true);
    expect(saved()).toBe("```python\nconst a = 1;\n```");
    survives();
  });

  it("plain text writes a bare fence and a null attr, as parse does", () => {
    load(md);
    setCodeLanguage(editor, posOf("codeBlock"), null);
    expect(saved()).toBe("```\nconst a = 1;\n```");
    expect(editor.state.doc.nodeAt(posOf("codeBlock"))!.attrs.language).toBeNull();
    survives();
  });

  it("choosing the current language changes nothing", () => {
    load(md);
    const before = editor.state.doc;
    setCodeLanguage(editor, posOf("codeBlock"), "ts");
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it("puts the caret into the block", () => {
    load("Intro\n\n" + md);
    editor.commands.setTextSelection(1);
    setCodeLanguage(editor, posOf("codeBlock"), "go");
    expect(codeBlockAt(editor.state)).toBe(posOf("codeBlock"));
  });
});

describe("filterLanguages", () => {
  const ALIASES = { js: "javascript", py: "python", sh: "bash" };

  it("lists plain text first, then every language", () => {
    const rows = filterLanguages("", CODE_LANGUAGES, ALIASES);
    expect(rows[0]).toEqual({ label: PLAIN_TEXT, value: null });
    expect(rows).toHaveLength(CODE_LANGUAGES.length + 1);
  });

  it("matches names fuzzily and aliases by prefix", () => {
    expect(filterLanguages("py", CODE_LANGUAGES, ALIASES).map((r) => r.value)).toContain("python");
    expect(filterLanguages("js", CODE_LANGUAGES, ALIASES).map((r) => r.value)).toContain(
      "javascript",
    );
  });

  it("offers a language it doesn't list as typed", () => {
    const rows = filterLanguages("elixir", CODE_LANGUAGES, ALIASES);
    expect(rows.at(-1)).toEqual({ label: 'use "elixir"', value: "elixir" });
    // never a listed language or an alias
    expect(
      filterLanguages("rust", CODE_LANGUAGES, ALIASES).some((r) => r.label.startsWith("use")),
    ).toBe(false);
  });
});

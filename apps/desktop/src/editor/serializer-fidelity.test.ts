// serializer-fidelity.test.ts — what the editor holds must mean the same thing
// after a save and a reopen. round-trip.test.ts pins the disk side (a file's
// bytes reach a fixed point); this file pins the document side: a doc the user
// built in the editor serializes to markdown that parses back to the SAME doc.
//
// The manager comes from a real Editor over buildExtensions(), the way the app
// builds it — never a bare MarkdownManager, which would share marked's global
// parser instead of the editor's private one.
import { describe, expect, it } from "vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import type { MarkdownManager } from "@tiptap/markdown";
import { buildExtensions } from "./extensions";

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
// nodeFromJSON().toJSON() normalizes the way the live editor does.
const parse = (md: string): JSONContent => schema.nodeFromJSON(manager.parse(md)).toJSON();
const ser = (d: JSONContent): string => manager.serialize(d);
const doc = (...blocks: JSONContent[]): JSONContent =>
  schema.nodeFromJSON({ type: "doc", content: blocks }).toJSON();
const p = (...inl: (string | JSONContent)[]): JSONContent => ({
  type: "paragraph",
  content: inl.map((x) => (typeof x === "string" ? { type: "text", text: x } : x)),
});
const BR: JSONContent = { type: "hardBreak" };
/** What the editor holds survives a save + reopen. */
const survives = (d: JSONContent) => expect(parse(ser(d))).toEqual(d);

describe("paragraph block-marker escapes", () => {
  it.each([
    "# not heading",
    "###### six",
    "- x",
    "+ x",
    "* x",
    "1. x",
    "1) x",
    "2026. year",
    "a. x",
    "A. x",
    "i. x",
    "iv. x",
    "---",
    "***",
    "___",
    "- - -",
    "===",
    "> quote",
    "    four spaces",
    "| a | b |",
    "[ ] task",
  ])("paragraph text %j survives", (lit) => {
    survives(doc(p(lit)));
  });

  it.each(["- item", "1. item", "+ item", "# h", "---", "===", "a. item"])(
    "a hard-break line %j survives",
    (tail) => {
      survives(doc(p("intro", BR, tail)));
    },
  );

  // An indented line is written with a leading `&#32;`/`&#9;` entity; the
  // parse side decodes it at the same line starts.
  it.each(["    four spaces", "\tTab start"])("indented text %j writes and reads back", (t) => {
    expect(ser(doc(p(t)))).toMatch(/^&#(32|9);/);
    survives(doc(p(t)));
    survives(doc(p("intro", BR, t)));
  });

  it("a literal &#32; in the middle of text is unchanged", () => {
    survives(doc(p("a &#32; b")));
    expect(parse("a &#32; b")).toEqual(doc(p("a &#32; b")));
  });

  // A soft newline inside a text node is a line start in the file too.
  it.each(["- item", "1. item", "# h", "---", "    code"])(
    "a soft-newline line %j survives",
    (tail) => {
      survives(doc(p(`intro\n${tail}`)));
    },
  );

  it.each(["\\# x", "1\\. x", "\\- x", "a\\. x"])("file escape %j is kept on save", (md) => {
    expect(ser(parse(md))).toBe(md);
  });

  it.each(["plain text", "a - b", "version 1.2", "#hashtag", "1.5 litres", "-5 degrees", "--flag"])(
    "text %j gains no escape",
    (t) => {
      expect(ser(doc(p(t)))).toBe(t);
    },
  );
});

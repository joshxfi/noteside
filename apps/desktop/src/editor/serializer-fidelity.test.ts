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
import { escapeDollars } from "./markdown-escapes";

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

  // An indented line is written with a leading `&#32;`/`&#9;` entity, which
  // the parser decodes like any numeric character reference.
  it.each(["    four spaces", "\tTab start"])("indented text %j writes and reads back", (t) => {
    expect(ser(doc(p(t)))).toMatch(/^&#(32|9);/);
    survives(doc(p(t)));
    survives(doc(p("intro", BR, t)));
  });

  // Typed `&#32;` text is saved with its `&` escaped, so it reads back as the
  // same characters, at a line start too. It used to decode twice there.
  it.each(["a &#32; b", "&#32;x", "&#9;x", "intro\n&#32;x"])(
    "literal entity text %j survives",
    (t) => {
      survives(doc(p(t)));
    },
  );

  // In a file, a numeric character reference is a character, as CommonMark
  // reads it.
  it("a &#32; written in the file reads as a space", () => {
    expect(parse("a &#32; b")).toEqual(doc(p("a   b")));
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

describe("inline fidelity", () => {
  describe("dollars", () => {
    it.each([
      ["Lunch $12, dinner $30", "Lunch $12, dinner $30"],
      ["a$b$c", "a\\$b\\$c"],
      ["$x$", "\\$x\\$"],
      ["$5 and $10", "$5 and $10"],
    ])("escapeDollars(%j) is %j", (text, want) => {
      expect(escapeDollars(text)).toBe(want);
    });

    it("prices in editor text are not math", () => {
      survives(doc(p("Lunch $12, dinner $30")));
    });

    it("a dollar pair the math rule would read is escaped", () => {
      survives(doc(p("a$b$c")));
    });

    it("a file with prices opens as text and saves unchanged", () => {
      expect(parse("costs $5 and $10")).toEqual(doc(p("costs $5 and $10")));
      expect(ser(parse("costs $5 and $10"))).toBe("costs $5 and $10");
    });

    it("a file's escaped dollars are kept", () => {
      expect(ser(parse("\\$x\\$"))).toBe("\\$x\\$");
    });

    it("inline math edited with outer spaces reopens as math", () => {
      const d = doc(p({ type: "inlineMath", attrs: { latex: " x " } }));
      expect(ser(d)).toBe("$x$");
      const node = parse(ser(d)).content![0].content![0];
      expect(node.type).toBe("inlineMath");
      expect(node.attrs?.latex).toBe("x");
    });

    it("real inline math still works", () => {
      expect(parse("$x^2$").content![0].content![0].type).toBe("inlineMath");
      expect(ser(parse("see $x^2$ here"))).toBe("see $x^2$ here");
    });

    it("dollars inside code are not escaped", () => {
      expect(ser(parse("`$a$`"))).toBe("`$a$`");
      expect(ser(parse("```\n$a$\n```"))).toBe("```\n$a$\n```");
    });
  });

  describe("marks around code", () => {
    it.each(["*`x`*", "~~`x`~~", "**`x`**"])("%j is written back as it was", (md) => {
      expect(ser(parse(md))).toBe(md);
    });
  });

  describe("backticks in code", () => {
    const code = (text: string): JSONContent => ({
      type: "text",
      text,
      marks: [{ type: "code" }],
    });

    it.each(["a`b", "`x`"])("code text %j survives", (t) => {
      survives(doc(p(code(t))));
    });

    it("a double-backtick span is kept", () => {
      expect(ser(parse("Use `` `x` `` here"))).toBe("Use `` `x` `` here");
    });

    it("code without backticks keeps single-backtick fences", () => {
      expect(ser(doc(p("see ", code("a b"), " ok")))).toBe("see `a b` ok");
    });
  });

  describe("link destinations", () => {
    const link = (text: string, href: string): JSONContent => ({
      type: "text",
      text,
      marks: [{ type: "link", attrs: { href } }],
    });

    it.each(["my file.md", "a(b).md", "a)b.md", "tab\there.md"])("href %j survives", (href) => {
      survives(doc(p(link("doc", href))));
    });

    it("an angle-bracket destination is kept", () => {
      expect(ser(parse("[doc](<my file.md>)"))).toBe("[doc](<my file.md>)");
    });

    it("a plain destination is written bare", () => {
      expect(ser(parse("[doc](https://e.com/a(b))"))).toBe("[doc](https://e.com/a(b))");
    });

    it("an href that opens with < survives", () => {
      survives(doc(p(link("doc", "<b>"))));
    });

    // markdownLinks: typing `[t](url 'say "hi"')` makes a title holding `"`.
    const titled = (title: string): JSONContent => ({
      type: "text",
      text: "doc",
      marks: [{ type: "link", attrs: { href: "https://e.com", title } }],
    });
    it.each(['say "hi"', "back\\slash", "plain"])("title %j survives", (title) => {
      survives(doc(p(titled(title))));
    });
  });

  // Typed `[text](url)` becomes a link mark through Link's markdownLinks input
  // rule (the rule itself needs a mounted view; the e2e types it).
  describe("markdown link syntax", () => {
    const linkExt = editor.extensionManager.extensions.find((e) => e.name === "link");
    it("is enabled on the app's link mark", () => {
      expect(linkExt?.options.markdownLinks).toBe(true);
    });
    it("the link it makes saves as the syntax that was typed", () => {
      const made: JSONContent = {
        type: "text",
        text: "text",
        marks: [{ type: "link", attrs: { href: "https://e.com" } }],
      };
      expect(ser(doc(p("see ", made)))).toBe("see [text](https://e.com)");
      survives(doc(p("see ", made)));
    });
  });
});

describe("block fidelity", () => {
  type Inline = string | JSONContent;
  const codeBlock = (text: string): JSONContent => ({
    type: "codeBlock",
    attrs: { language: null },
    content: [{ type: "text", text }],
  });
  const row = (type: "tableHeader" | "tableCell", cells: Inline[]): JSONContent => ({
    type: "tableRow",
    content: cells.map((c) => ({ type, content: [p(c)] })),
  });
  /** A table: the header row, then body rows. */
  const table = (header: Inline[], ...body: Inline[][]): JSONContent => ({
    type: "table",
    content: [row("tableHeader", header), ...body.map((r) => row("tableCell", r))],
  });
  const codeText = (text: string): JSONContent => ({
    type: "text",
    text,
    marks: [{ type: "code" }],
  });
  /** The text of every cell of the table's second row, after save + reopen. */
  const reopenedBodyRow = (d: JSONContent): JSONContent[] => {
    const t = parse(ser(d)).content!.find((n) => n.type === "table")!;
    return t.content![1].content!;
  };
  const listItems = (md: string): number => {
    const list = parse(md).content!.find((n) => /List$/.test(n.type ?? ""))!;
    return list.content!.length;
  };

  describe("code fences", () => {
    it.each(["a\n```\nb", "```js\nx\n```"])("code text %j survives", (t) => {
      survives(doc(codeBlock(t)));
    });

    it.each(["~~~\n```\nx\n```\n~~~", "````md\n```js\nx\n```\n````"])(
      "a file fenced around a fence line, %j, keeps its code",
      (md) => {
        expect(parse(ser(parse(md)))).toEqual(parse(md));
      },
    );

    it("a plain code block is written as before", () => {
      expect(ser(parse("```js\nx\n```"))).toBe("```js\nx\n```");
    });
  });

  describe("table pipes", () => {
    it("a cell holding a literal backslash-pipe survives", () => {
      survives(doc(table(["h1", "h2"], ["a\\|b", "z"])));
    });

    it("a cell holding inline code with a pipe survives", () => {
      survives(doc(table(["h1", "h2"], [codeText("a|b"), "z"])));
    });

    it("a plain pipe is written escaped", () => {
      const d = doc(table(["h"], ["pi|pe"]));
      expect(ser(d)).toContain("pi\\|pe");
      survives(d);
    });

    // Code and math content is written raw, so its backslash before a pipe
    // can't survive GFM's cell unescape; the row must still not split.
    it.each([
      ["inline code", codeText("a\\|b")],
      ["inline math", { type: "inlineMath", attrs: { latex: "\\|x\\|" } }],
    ])("a cell holding %s with a backslash-pipe keeps the row intact", (_, inl) => {
      const cells = reopenedBodyRow(doc(table(["h1", "h2"], [inl, "z"])));
      expect(cells).toHaveLength(2);
      expect(cells[1].content![0].content![0].text).toBe("z");
    });
  });

  describe("wide table rows", () => {
    const md = "| a |\n| --- |\n| x | kept |";

    it("cells past the header width are kept", () => {
      expect(ser(parse(md))).toContain("kept");
    });

    it("the widened table is a fixed point", () => {
      expect(ser(parse(ser(parse(md))))).toBe(ser(parse(md)));
    });

    it.each([
      ["a | b\n--- | ---\nx | y | z | w\n\nafter", "after"],
      ["| a |\n| --- |\n| x | y |\n> quote", "> quote"],
    ])("the block after a widened table, in %j, is kept", (src, tail) => {
      expect(ser(parse(src))).toContain(tail);
    });

    it("a pipe inside a code span does not widen the table", () => {
      expect(ser(parse("| a |\n| --- |\n| `c|d` | e |"))).toMatch(/^\n?\| a +\| +\|\n/);
    });
  });

  describe("empty list items", () => {
    it("an empty ordered item keeps its place", () => {
      const out = ser(parse("Steps:\n\n1.\n2. b"));
      expect(out).toMatch(/^Steps:\n\n1\.\s*\n2\. b/);
      expect(listItems(out)).toBe(2);
    });

    it("a task list with an empty item keeps 2 items", () => {
      expect(listItems(ser(parse("- [ ]\n- [ ] b")))).toBe(2);
    });

    // An empty item is written as a bare `-` (NsListItem): `- \n- b` reopened
    // as paragraph text `- ` plus a one-item list.
    it("an empty bullet item keeps 2 items", () => {
      expect(listItems(ser(parse("-\n- b")))).toBe(2);
    });
  });
});

describe("unsupported syntax survives", () => {
  it.each([
    "[![build](https://ci/badge.svg)](https://ci/run)",
    "See [![b](x.png)](https://e.com) here",
    "![plain](x.png)",
    '![titled](x.png "T")',
    "Hi\n\n[//]: # (private comment)",
    "Text[^1]\n\n[^1]: a longer footnote with spaces",
    "Text[^n]\n\n[^n]: first line\n  continued line",
    "Text[^n]\n\n[^n]: first line\n\n  second paragraph\n\nafter",
  ])("%j is written back as it was", (md) => {
    expect(ser(parse(md))).toBe(md);
  });

  it("a footnote stays a footnote", () => {
    const out = ser(parse("Text[^a]\n\n[^a]: def"));
    expect(out).toContain("[^a]");
    expect(out).not.toContain("[^a](");
    expect(out).toContain("[^a]: def");
  });

  it("a footnote reference is an inline node", () => {
    expect(parse("Text[^a]").content![0].content![1]).toEqual({
      type: "footnoteRef",
      attrs: { label: "a" },
    });
  });

  it("a link whose text looks like a footnote is still a link", () => {
    const md = "[^x](https://e.com)";
    expect(parse(md).content![0].content![0].marks![0].type).toBe("link");
    expect(ser(parse(md))).toBe(md);
  });

  it("a used reference definition is kept (its link is inlined)", () => {
    const out = ser(parse("See [x][r].\n\n[r]: https://e.com"));
    expect(out).toContain("[r]: https://e.com");
    expect(ser(parse(out))).toBe(out);
  });
});

describe("empty list items and heading breaks", () => {
  const item = (...blocks: JSONContent[]): JSONContent => ({
    type: "listItem",
    content: blocks.length ? blocks : [{ type: "paragraph" }],
  });
  const ul = (...items: JSONContent[]): JSONContent => ({ type: "bulletList", content: items });
  const ol = (...items: JSONContent[]): JSONContent => ({
    type: "orderedList",
    attrs: { start: 1 },
    content: items,
  });

  it("keeps a list whose only item is empty", () => {
    expect(ser(doc(ul(item())))).toBe("-");
    survives(doc(ul(item())));
    survives(doc(ul(item(), item()), p("after")));
    survives(doc(ol(item())));
    survives(doc({ type: "blockquote", content: [ul(item())] }));
  });

  it("keeps an empty last item and is a fixed point", () => {
    const d = doc(ul(item(p("x")), item()));
    survives(d);
    const once = ser(d);
    expect(ser(parse(once))).toBe(once);
  });

  it("saves a hard break in a heading as a space instead of splitting it", () => {
    const h = (...inl: JSONContent[]): JSONContent => ({
      type: "heading",
      attrs: { level: 2 },
      content: inl,
    });
    const t = (text: string): JSONContent => ({ type: "text", text });
    expect(ser(doc(h(t("a"), BR, t("b"))))).toBe("## a b");
    expect(parse("## a b")).toEqual(doc(h(t("a b"))));
  });
});

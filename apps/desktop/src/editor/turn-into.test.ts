// "Turn into" over REAL ProseMirror state from the app's schema: markdown in,
// the conversion applied, and every result checked the way a save checks it:
// the doc is valid, it reopens as the same doc, and its markdown is a fixed
// point. Then the specific shapes each conversion should produce.
import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { history, undo } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import {
  AllSelection,
  EditorState,
  NodeSelection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { BLOCK_TYPES, TURN_INTO_TYPES } from "./block-types";
import { markdownExtensions, privateMarked } from "./extensions";
import { applyTurnInto, blockTypeAt, type TurnTarget, turnIntoTr } from "./turn-into";

const exts = markdownExtensions();
const schema = getSchema(exts);
const manager = new MarkdownManager({ marked: privateMarked(), extensions: exts });
const docOf = (md: string): PMNode => schema.nodeFromJSON(manager.parse(md));
const md = (doc: PMNode): string => manager.serialize(doc.toJSON());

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

function stateOf(source: string, anchor = "alpha", head?: string): EditorState {
  const doc = docOf(source);
  const a = posOf(doc, anchor, 2);
  const h = head === undefined ? a : posOf(doc, head, 2);
  return EditorState.create({ doc, selection: TextSelection.create(doc, a, h) });
}

/** Text with inline leaves as their markdown source, whitespace removed:
 *  what a conversion must keep. */
function letters(doc: PMNode): string {
  return doc
    .textBetween(0, doc.content.size, "", (n) => {
      if (n.type.name === "inlineMath") return `$${n.attrs.latex}$`;
      if (n.type.name === "footnoteRef") return `[^${n.attrs.label}]`;
      return "";
    })
    .replace(/\s+/g, "");
}

/** Whether the selection head sits in a block of type `target`: its
 *  textblock for text targets, else its nearest list item or wrapper. */
function headIsIn(state: EditorState, target: TurnTarget): boolean {
  const $h = state.selection.$head;
  const tb = $h.parent;
  if (target === "paragraph" || target === "codeBlock") return tb.type.name === target;
  if (target.startsWith("heading")) {
    return tb.type.name === "heading" && `heading${tb.attrs.level}` === target;
  }
  for (let d = $h.depth - 1; d >= 1; d--) {
    const n = $h.node(d);
    if (n.type.name === "listItem" || n.type.name === "taskItem") {
      return $h.node(d - 1).type.name === target;
    }
    if (n.type.name === "blockquote") return target === "blockquote";
    if (n.type.name === "callout") return target === `callout-${n.attrs.kind}`;
  }
  return false;
}

/** The first word of the textblock holding the selection head. */
const headWord = (state: EditorState) =>
  state.selection.$head.parent.textContent.trim().split(/\s+/)[0];

const TARGETS = TURN_INTO_TYPES.map((t) => t.turnInto);

const FIXTURES: Record<string, () => EditorState> = {
  paragraph: () => stateOf("alpha one"),
  heading: () => stateOf("# alpha one"),
  "bullet middle item": () => stateOf("- one\n- alpha\n- three"),
  "ordered middle item": () => stateOf("1. one\n2. alpha\n3. three"),
  "task item": () => stateOf("- [ ] one\n- [x] alpha\n- [ ] three"),
  "nested item": () => stateOf("- one\n  - alpha\n  - two\n- three"),
  "item with children": () => stateOf("- alpha\n  - child\n- three"),
  quote: () => stateOf("> alpha\n>\n> more"),
  callout: () => stateOf("> [!TIP]\n> alpha"),
  "code block": () => stateOf("```ts\nalpha\n\nbeta\n```"),
  "paragraph between lists": () => stateOf("- one\n\nalpha\n\n- three"),
  "paragraph between numbered lists": () => stateOf("1. one\n\nalpha\n\n3. three"),
  "inline leaves": () => stateOf("alpha **bold** $x^2$ and[^1]\n\n[^1]: note"),
  "list in a callout": () => stateOf("> [!NOTE]\n> - one\n> - alpha"),
  "multi-block range": () => stateOf("alpha\n\n## beta\n\ngamma", "alpha", "gamma"),
  "range across list items": () => stateOf("- one\n- alpha\n- gamma\n- four", "alpha", "gamma"),
  "range from text into a list": () => stateOf("alpha\n\n- beta\n- gamma", "alpha", "beta"),
};

describe("every fixture × every target saves and reopens as itself", () => {
  for (const [name, make] of Object.entries(FIXTURES)) {
    for (const target of TARGETS) {
      it(`${name} → ${target}`, () => {
        const state = make();
        const result = turnIntoTr(state, target);
        if ("error" in result) throw new Error(`refused: ${result.error}`);
        const next = state.apply(result.tr);
        next.doc.check();
        const saved = md(next.doc);
        expect(docOf(saved).toJSON()).toEqual(next.doc.toJSON());
        expect(md(docOf(saved))).toBe(saved);
        // no text lost (marks may be, into code)
        expect(letters(next.doc)).toBe(letters(state.doc));
        // the caret stays on the converted text, in the converted block
        expect(next.selection.$head.parent.textContent).toContain(headWord(state));
        expect(headIsIn(next, target)).toBe(true);
      });
    }
  }
});

const run = (state: EditorState, target: TurnTarget) => {
  const result = turnIntoTr(state, target);
  if ("error" in result) return result.error;
  return md(state.apply(result.tr).doc).trim();
};

describe("turn into: the shapes", () => {
  it("text and headings retype the caret's block", () => {
    expect(run(stateOf("alpha"), "heading2")).toBe("## alpha");
    expect(run(stateOf("# alpha"), "paragraph")).toBe("alpha");
    expect(run(stateOf("# alpha"), "heading3")).toBe("### alpha");
  });

  it("a list item splits its list, and numbering continues after it", () => {
    expect(run(stateOf("- one\n- alpha\n- three"), "heading1")).toBe("- one\n\n# alpha\n\n- three");
    expect(run(stateOf("1. one\n2. alpha\n3. three"), "paragraph")).toBe(
      "1. one\n\nalpha\n\n3. three",
    );
  });

  it("a list turned into another kind retypes the whole list", () => {
    expect(run(stateOf("- one\n- alpha"), "orderedList")).toBe("1. one\n2. alpha");
    expect(run(stateOf("- one\n- alpha"), "taskList")).toBe("- [ ] one\n- [ ] alpha");
    expect(run(stateOf("- [x] one\n- [ ] alpha"), "bulletList")).toBe("- one\n- alpha");
    // a task item keeps its check through a round trip of kinds
    const s = stateOf("- [x] alpha");
    const r = turnIntoTr(s, "orderedList");
    if ("error" in r) throw new Error();
    const back = turnIntoTr(s.apply(r.tr), "taskList");
    if ("error" in back) throw new Error();
    expect(md(s.apply(r.tr).apply(back.tr).doc).trim()).toBe("- [ ] alpha");
  });

  it("a nested item becomes a child block of its parent item", () => {
    expect(run(stateOf("- one\n  - alpha\n- three"), "paragraph")).toBe(
      "- one\n\n  alpha\n- three",
    );
  });

  it("an item's nested list stays with it", () => {
    expect(run(stateOf("- alpha\n  - child"), "heading2")).toBe("## alpha\n\n- child");
    expect(run(stateOf("- alpha\n  - child"), "blockquote")).toBe("> alpha\n>\n> - child");
  });

  it("a new list joins a neighbouring list of the same kind", () => {
    expect(run(stateOf("- one\n\nalpha\n\n- three"), "bulletList")).toBe("- one\n- alpha\n- three");
    // a task list next to a bullet list stays its own list
    expect(run(stateOf("- one\n\nalpha"), "taskList")).toBe("- one\n\n- [ ] alpha");
  });

  it("quote and callout swap their wrapper and keep their content", () => {
    expect(run(stateOf("> alpha\n>\n> - item"), "callout-warning")).toBe(
      "> [!WARNING]\n> alpha\n>\n> - item",
    );
    expect(run(stateOf("> [!TIP]\n> alpha"), "callout-caution")).toBe("> [!CAUTION]\n> alpha");
    expect(run(stateOf("> [!TIP]\n> alpha"), "blockquote")).toBe("> alpha");
    expect(run(stateOf("> [!TIP]\n> alpha\n>\n> more"), "paragraph")).toBe("alpha\n\nmore");
  });

  it("several blocks become one quote, one list, one code block", () => {
    const src = "alpha\n\n## beta\n\ngamma";
    expect(run(stateOf(src, "alpha", "gamma"), "blockquote")).toBe(
      "> alpha\n>\n> ## beta\n>\n> gamma",
    );
    expect(run(stateOf(src, "alpha", "gamma"), "bulletList")).toBe("- alpha\n- beta\n- gamma");
    expect(run(stateOf(src, "alpha", "gamma"), "codeBlock")).toBe("```\nalpha\nbeta\ngamma\n```");
  });

  it("code takes inline leaves as source and drops marks", () => {
    expect(run(stateOf("alpha **bold** $x^2$ and[^1]\n\n[^1]: note"), "codeBlock")).toBe(
      "```\nalpha bold $x^2$ and[^1]\n```\n\n[^1]: note",
    );
  });

  it("code turns into one block per non-empty line", () => {
    expect(run(stateOf("```ts\nalpha\n\nbeta\n```"), "paragraph")).toBe("alpha\n\nbeta");
    expect(run(stateOf("```ts\nalpha\n\nbeta\n```"), "taskList")).toBe("- [ ] alpha\n- [ ] beta");
  });

  it("a heading gets no line breaks", () => {
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text("alpha"),
        schema.node("hardBreak"),
        schema.text("beta"),
      ]),
    ]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
    expect(run(state, "heading1")).toBe("# alpha beta");
  });

  it("the type it already has changes nothing", () => {
    for (const [src, target] of [
      ["alpha", "paragraph"],
      ["- one\n- alpha", "bulletList"],
      ["> [!TIP]\n> alpha", "callout-tip"],
      ["```\nalpha\n```", "codeBlock"],
    ] as const) {
      const r = turnIntoTr(stateOf(src), target);
      expect("tr" in r && r.tr.docChanged).toBe(false);
    }
  });

  it("refuses inside a table", () => {
    const state = stateOf("| a | b |\n| - | - |\n| alpha | c |");
    for (const t of TARGETS) expect(turnIntoTr(state, t)).toEqual({ error: "table" });
    expect(blockTypeAt(state)).toBeNull();
  });

  it("refuses a range holding a block with no text to convert, whole", () => {
    const state = stateOf("alpha\n\n---\n\ngamma", "alpha", "gamma");
    expect(turnIntoTr(state, "heading1")).toEqual({ error: "unsupported" });
    const all = EditorState.create({
      doc: docOf("alpha\n\n$$x$$"),
      selection: new AllSelection(docOf("alpha\n\n$$x$$")),
    });
    expect(turnIntoTr(all, "paragraph")).toEqual({ error: "unsupported" });
  });

  it("a callout holding a divider swaps wrappers but won't unwrap", () => {
    const state = stateOf("> [!NOTE]\n> alpha\n>\n> ---");
    expect(turnIntoTr(state, "paragraph")).toEqual({ error: "unsupported" });
    expect(turnIntoTr(state, "bulletList")).toEqual({ error: "unsupported" });
    expect(run(state, "blockquote")).toBe("> alpha\n>\n> ---");
  });

  it("a node selection (the grip) converts the whole block", () => {
    const doc = docOf("- alpha\n- two\n\nafter");
    const state = EditorState.create({ doc, selection: NodeSelection.create(doc, 0) });
    expect(run(state, "paragraph")).toBe("alpha\n\ntwo\n\nafter");
    expect(run(state, "orderedList")).toBe("1. alpha\n2. two\n\nafter");
    const r = turnIntoTr(state, "heading1");
    if ("error" in r) throw new Error();
    const next = state.apply(r.tr);
    expect(next.selection.empty).toBe(true);
    expect(next.selection.$head.parent.textContent).toBe("alpha");
  });

  it("a range stays a range over the same text", () => {
    const state = stateOf("alpha\n\nbeta gamma", "alpha", "gamma");
    const r = turnIntoTr(state, "bulletList");
    if ("error" in r) throw new Error();
    const next = state.apply(r.tr);
    expect(next.doc.textBetween(next.selection.from, next.selection.to, "|")).toBe(
      state.doc.textBetween(state.selection.from, state.selection.to, "|"),
    );
  });

  it("blockTypeAt names the caret's block", () => {
    expect(blockTypeAt(stateOf("## alpha"))).toBe("heading2");
    expect(blockTypeAt(stateOf("1. alpha"))).toBe("orderedList");
    expect(blockTypeAt(stateOf("> [!NOTE]\n> alpha"))).toBe("callout-note");
    expect(blockTypeAt(stateOf("#### alpha"))).toBeNull();
  });
});

describe("the turn-into list is the slash menu's", () => {
  it("offers every text block type, and nothing without text", () => {
    expect(TURN_INTO_TYPES.map((t) => t.title)).toEqual([
      "Text",
      "Heading 1",
      "Heading 2",
      "Heading 3",
      "Bullet list",
      "Numbered list",
      "Task list",
      "Code block",
      "Quote",
      "Note callout",
      "Tip callout",
      "Important callout",
      "Warning callout",
      "Caution callout",
    ]);
    const without = BLOCK_TYPES.filter((t) => !t.turnInto).map((t) => t.title);
    expect(without).toEqual(["Table", "Math block", "Inline math", "Divider"]);
  });
});

describe("undo", () => {
  // 500ms is the stock typing group; vim mode holds one open for 30s.
  for (const newGroupDelay of [500, 30_000]) {
    it(`one conversion is one undo step, apart from typing around it (${newGroupDelay}ms groups)`, () => {
      const doc = docOf("x");
      let state = EditorState.create({
        doc,
        selection: TextSelection.create(doc, 1, 2),
        plugins: [history({ newGroupDelay })],
      });
      const view = {
        get state() {
          return state;
        },
        dispatch: (tr: Transaction) => {
          state = state.apply(tr);
        },
      };
      view.dispatch(state.tr.insertText("alpha"));
      expect(applyTurnInto(view, "heading1")).toBeNull();
      view.dispatch(state.tr.insertText("!"));
      const now = () => md(state.doc).trim();
      expect(now()).toBe("# alpha!");
      undo(state, view.dispatch);
      expect(now()).toBe("# alpha");
      undo(state, view.dispatch);
      expect(now()).toBe("alpha");
      // the caret is still in the block, so typing goes on there
      expect(state.selection.$head.parent.textContent).toBe("alpha");
    });
  }
});

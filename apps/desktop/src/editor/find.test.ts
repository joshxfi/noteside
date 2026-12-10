// The incremental search-highlight plugin: after ANY transaction, the mapped-
// and-rescanned decoration set must equal a full rescan of the new document.
// Real docs from the app's own schema, real ProseMirror transactions.
import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node as PMNode } from "@tiptap/pm/model";
import { closeHistory, history, undo } from "@tiptap/pm/history";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { markdownExtensions, privateMarked } from "./extensions";
import {
  type FindOptions,
  FIND_META,
  FULL_RESCAN_STEPS,
  ONE_STEP_BLOCKS,
  makeQuery,
  replaceAllTr,
  replaceCurrentTr,
  searchKey,
  searchPlugin,
} from "./find";

const exts = markdownExtensions();
const schema = getSchema(exts);
const manager = new MarkdownManager({ extensions: exts, marked: privateMarked() });
const docOf = (md: string): PMNode => schema.nodeFromJSON(manager.parse(md));
const mdOf = (state: EditorState): string => manager.serialize(state.doc.toJSON());

const query = (text: string, opts: Partial<FindOptions> = {}) => makeQuery(text, opts);

function stateOf(md: string, q?: string, opts: Partial<FindOptions> = {}): EditorState {
  let state = EditorState.create({ doc: docOf(md), plugins: [searchPlugin(), history()] });
  if (q !== undefined) state = state.apply(state.tr.setMeta(searchKey, query(q, opts)));
  return state;
}

type R = [number, number];
const ranges = (state: EditorState): R[] =>
  searchKey
    .getState(state)!
    .matches.find()
    .map((d) => [d.from, d.to] as R);

/** The oracle: a full scan of the current doc with the current query. */
function fullRanges(state: EditorState): R[] {
  const q = searchKey.getState(state)!.query;
  const out: R[] = [];
  if (!q.valid) return out;
  for (let pos = 0; ;) {
    const next = q.findNext(state, pos, state.doc.content.size);
    if (!next) break;
    out.push([next.from, next.to]);
    pos = Math.max(next.to, pos + 1);
  }
  return out;
}

const classesAt = (state: EditorState): string[] =>
  searchKey
    .getState(state)!
    .deco.find()
    .map(
      (d) =>
        (d.spec as { class?: string }).class ??
        (d as unknown as { type: { attrs: { class: string } } }).type.attrs.class,
    );

/** Text position of the first `needle` inside a textblock. */
function posOf(doc: PMNode, needle: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found !== -1) return false;
    if (node.isTextblock) {
      const i = node.textContent.indexOf(needle);
      if (i !== -1) found = pos + 1 + i;
      return false;
    }
    return true;
  });
  if (found === -1) throw new Error(`no "${needle}"`);
  return found;
}

const apply = (state: EditorState, f: (tr: Transaction) => Transaction) => state.apply(f(state.tr));

describe("search highlights", () => {
  it("setting a query paints every match; an empty query clears", () => {
    let s = stateOf("zebra one zebra\n\n- zebra item\n\n```\nzebra code\n```", "zebra");
    expect(ranges(s)).toHaveLength(4);
    expect(ranges(s)).toEqual(fullRanges(s));
    s = s.apply(s.tr.setMeta(searchKey, query("")));
    expect(ranges(s)).toEqual([]);
  });

  it("typing a new match, breaking one, and deleting one stay exact", () => {
    let s = stateOf("zebra one zebra", "zebra");
    // a new match typed at the end
    s = apply(s, (tr) => tr.insertText(" zebra", posOf(s.doc, "one") + 9));
    expect(ranges(s)).toEqual(fullRanges(s));
    expect(ranges(s)).toHaveLength(3);
    // breaking the middle of the first match
    s = apply(s, (tr) => tr.insertText("X", posOf(s.doc, "zebra") + 2));
    expect(ranges(s)).toEqual(fullRanges(s));
    expect(ranges(s)).toHaveLength(2);
    // deleting a whole match
    const p = posOf(s.doc, "zebra");
    s = apply(s, (tr) => tr.delete(p, p + 5));
    expect(ranges(s)).toEqual(fullRanges(s));
    expect(ranges(s)).toHaveLength(1);
  });

  it("matches in untouched blocks survive edits elsewhere untouched", () => {
    let s = stateOf("zebra\n\nmiddle\n\nzebra tail", "zebra");
    const before = ranges(s);
    s = apply(s, (tr) => tr.insertText("!!", posOf(s.doc, "middle") + 6));
    // the first match is unmoved; the last shifted by 2
    expect(ranges(s)).toEqual([before[0], [before[1][0] + 2, before[1][1] + 2]]);
    expect(ranges(s)).toEqual(fullRanges(s));
  });

  it("splitting a block through a match and joining blocks into one stay exact", () => {
    let s = stateOf("abzebracd\n\nxyz", "zebra");
    expect(ranges(s)).toHaveLength(1);
    s = apply(s, (tr) => tr.split(posOf(s.doc, "zebra") + 2));
    expect(ranges(s)).toEqual(fullRanges(s));
    expect(ranges(s)).toEqual([]);
    // join "ze" + "bracd" back: delete the block boundary
    const p = posOf(s.doc, "bracd");
    s = apply(s, (tr) => tr.delete(p - 2, p));
    expect(ranges(s)).toEqual(fullRanges(s));
    expect(ranges(s)).toHaveLength(1);
  });

  it("a mark-only step keeps the set identical", () => {
    let s = stateOf("zebra one zebra", "zebra");
    const before = searchKey.getState(s)!.matches;
    const p = posOf(s.doc, "one");
    s = apply(s, (tr) => tr.addMark(p, p + 3, schema.marks.bold.create()));
    expect(searchKey.getState(s)!.matches).toBe(before);
  });

  it("a selection-only transaction keeps the match set and re-classes the selected match active", () => {
    let s = stateOf("zebra one zebra", "zebra");
    const matches = searchKey.getState(s)!.matches;
    const [from, to] = ranges(s)[1];
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)));
    expect(searchKey.getState(s)!.matches).toBe(matches);
    expect(classesAt(s)).toEqual(["ProseMirror-search-match", "ProseMirror-active-search-match"]);
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, from)));
    expect(classesAt(s)).toEqual(["ProseMirror-search-match", "ProseMirror-search-match"]);
  });

  it("stays exact across a long randomized edit sequence (incremental === full rescan)", () => {
    let seed = 0x5eed1234;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const alphabet = ["a", "ab", "abab", " ", "b", "aba", "x"];
    let s = stateOf("abab ab\n\n- abab\n- ba\n\n> ab abab\n\n```\nab\nabab\n```\n\nplain", "abab");
    let replaces = 0;
    for (let i = 0; i < 400; i++) {
      const size = s.doc.content.size;
      const pos = rnd(size + 1);
      const $pos = s.doc.resolve(pos);
      const kind = rnd(10);
      let tr = s.tr;
      if (i % 5 === 0) {
        // a replace, the way the bar runs it (every fifth step: the LCG's low
        // bits are too regular to pick it reliably)
        const repl = ["", "ab", "X", "abab"][(i / 5) % 4];
        const r = i % 3 === 0 ? replaceAllTr(s, repl) : replaceCurrentTr(s, repl);
        if (!r) continue;
        s = s.apply(r.tr);
        expect(ranges(s)).toEqual(fullRanges(s));
        replaces++;
        continue;
      }
      if (kind < 5) {
        if (!$pos.parent.isTextblock) continue;
        tr = tr.insertText(alphabet[rnd(alphabet.length)], pos);
      } else if (kind < 8) {
        const to = Math.min(size, pos + 1 + rnd(6));
        if (to <= pos) continue;
        try {
          tr = tr.delete(pos, to);
        } catch {
          continue;
        }
      } else if (kind < 9) {
        if (!$pos.parent.isTextblock || $pos.parent.type.spec.code) continue;
        try {
          tr = tr.split(pos);
        } catch {
          continue;
        }
      } else {
        // toggle the query itself now and then
        tr = tr.setMeta(searchKey, query(rnd(2) ? "abab" : "ab"));
      }
      if (!tr.docChanged && !tr.getMeta(searchKey)) continue;
      s = s.apply(tr);
      expect(ranges(s)).toEqual(fullRanges(s));
    }
    expect(ranges(s).length + fullRanges(s).length).toBeGreaterThan(0);
    expect(replaces).toBeGreaterThan(20);
  });

  it(`a transaction of more than ${FULL_RESCAN_STEPS} steps rescans whole and stays exact`, () => {
    const md = Array.from({ length: 150 }, (_, i) => `zebra ${i} zebra`).join("\n\n");
    let s = stateOf(md, "zebra");
    // Replace all, forced to one step per textblock
    const r = replaceAllTr(s, "zebra zebra", Infinity)!;
    expect(r.tr.steps.length).toBeGreaterThan(FULL_RESCAN_STEPS);
    s = s.apply(r.tr);
    expect(ranges(s)).toEqual(fullRanges(s));
    expect(ranges(s)).toHaveLength(600);
    // and a many-step edit that is not a replace
    let tr = s.tr;
    s.doc.forEach((_node, offset) => {
      tr = tr.insertText("zebra", tr.mapping.map(offset + 1));
    });
    s = s.apply(tr);
    expect(ranges(s)).toEqual(fullRanges(s));
    expect(ranges(s)).toHaveLength(750);
  });
});

describe("replace all, one step or one per textblock", () => {
  // nested structure on purpose: lists, a quote, a table, code, an atom
  const unit = (i: number) =>
    [
      `zebra ${i} **zebra** $x$`,
      `- zebra item\n  - nested zebra`,
      `> quoted zebra`,
      `| zebra | b |\n| --- | --- |\n| c | zebra |`,
      "```\nzebra()\n```",
      `untouched ${i}`,
    ].join("\n\n");
  const md = Array.from({ length: 12 }, (_, i) => unit(i)).join("\n\n");

  it(`past ${ONE_STEP_BLOCKS} textblocks it is one step, with the same document`, () => {
    for (const [q, opts, repl] of [
      ["zebra", {}, "horse"],
      ["zebra", {}, ""],
      ["(ze)(bra)", { regexp: true }, "$2$1"],
      ["e", { caseSensitive: true }, "EE"],
    ] as const) {
      const s = stateOf(md, q, opts);
      const one = replaceAllTr(s, repl)!;
      const many = replaceAllTr(s, repl, Infinity)!;
      expect(one.tr.steps).toHaveLength(1);
      expect(many.tr.steps.length).toBeGreaterThan(ONE_STEP_BLOCKS);
      expect(one.count).toBe(many.count);
      expect(one.tr.doc.eq(many.tr.doc)).toBe(true);
      const after = s.apply(one.tr);
      expect(ranges(after)).toEqual(fullRanges(after));
      // the cursor lands at the same place both ways
      expect(after.selection.from).toBe(s.apply(many.tr).selection.from);
    }
  });

  it("keeps untouched blocks as the same nodes, so their DOM survives", () => {
    const s = stateOf(md, "zebra");
    const doc = s.apply(replaceAllTr(s, "horse")!.tr).doc;
    let kept = 0;
    doc.forEach((node) => {
      if (node.textContent.startsWith("untouched")) {
        let same = false;
        s.doc.forEach((old) => {
          if (old === node) same = true;
        });
        if (same) kept++;
      }
    });
    expect(kept).toBe(12);
  });

  it("keeps the cursor beside the text it was next to", () => {
    let s = stateOf(md, "zebra");
    const at = posOf(s.doc, "untouched 5") + 3; // "unt|ouched 5"
    s = selectRange(s, at);
    s = s.apply(replaceAllTr(s, "ox")!.tr);
    const $pos = s.selection.$from;
    expect(s.selection.empty).toBe(true);
    expect($pos.parent.textContent).toBe("untouched 5");
    expect($pos.parentOffset).toBe(3);
  });
});

/** The text of every textblock, joined by newlines. */
const texts = (state: EditorState): string => {
  const out: string[] = [];
  state.doc.descendants((node) => {
    if (!node.isTextblock) return true;
    out.push(node.textContent);
    return false;
  });
  return out.join("\n");
};

const selectRange = (s: EditorState, from: number, to = from) =>
  s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)));

describe("replace all", () => {
  it("replaces every match in one transaction and reports the count", () => {
    let s = stateOf("zebra one zebra\n\n- zebra item\n\n```\nzebra code\n```", "zebra");
    const r = replaceAllTr(s, "horse")!;
    expect(r.count).toBe(4);
    s = s.apply(r.tr);
    expect(mdOf(s)).toBe("horse one horse\n\n- horse item\n\n```\nhorse code\n```");
    expect(ranges(s)).toEqual([]);
  });

  it("keeps the marks of the text it replaces", () => {
    let s = stateOf("a **bold zebra** b `zebra` [zebra](https://x.y) *zebra*", "zebra");
    s = s.apply(replaceAllTr(s, "horse")!.tr);
    expect(mdOf(s)).toBe("a **bold horse** b `horse` [horse](https://x.y) *horse*");
  });

  it("an empty replacement deletes the matches", () => {
    let s = stateOf("zebra one zebra\n\ntwo zebra", "zebra");
    s = s.apply(replaceAllTr(s, "")!.tr);
    expect(texts(s)).toBe(" one \ntwo ");
  });

  it("inserts a plain replacement as typed, `$` included", () => {
    let s = stateOf("price, price", "price");
    s = s.apply(replaceAllTr(s, "$$5 $1 $&")!.tr);
    expect(texts(s)).toBe("$$5 $1 $&, $$5 $1 $&");
  });

  it("expands regex groups the way String.replace does", () => {
    const run = (text: string, re: string, repl: string) => {
      let s = stateOf(text, re, { regexp: true });
      s = s.apply(replaceAllTr(s, repl)!.tr);
      return texts(s);
    };
    expect(run("John Smith", "(\\w+) (\\w+)", "$2, $1")).toBe("Smith, John");
    expect(run("John Smith", "(?<first>\\w+) (?<last>\\w+)", "$<last> $<first>")).toBe(
      "Smith John",
    );
    expect(run("cost 5", "\\d", "$$$&")).toBe("cost $5");
    // `$10` with one group is group 1 and a literal 0; `$0` and `$9` stay literal
    expect(run("ab", "(a)b", "$10|$0|$9")).toBe("a0|$0|$9");
    expect(run("ab", "(a)(x)?b", "[$2]")).toBe("[]");
  });

  it("honours match case and whole word", () => {
    let s = stateOf("Zebra zebra zebras", "zebra", { caseSensitive: true });
    s = s.apply(replaceAllTr(s, "horse")!.tr);
    expect(texts(s)).toBe("Zebra horse horses");
    s = stateOf("Zebra zebra zebras", "zebra", { wholeWord: true });
    s = s.apply(replaceAllTr(s, "horse")!.tr);
    expect(texts(s)).toBe("horse horse zebras");
  });

  it("never replaces across an inline atom, and never reads inside a block atom", () => {
    // `a.*b` reads the inline math as U+FFFC and matches across it
    let s = stateOf("a $x$ b\n\na c b", "a.*b", { regexp: true });
    expect(ranges(s)).toHaveLength(2);
    const r = replaceAllTr(s, "gone")!;
    expect(r.count).toBe(1);
    s = s.apply(r.tr);
    expect(mdOf(s)).toBe("a $x$ b\n\ngone");
    // the same rule for Replace: it skips to the next replaceable match
    s = stateOf("a $x$ b\n\na c b", "a.*b", { regexp: true });
    const one = replaceCurrentTr(s, "gone")!;
    s = s.apply(one.tr);
    expect(mdOf(s)).toBe("a $x$ b\n\ngone");
    // only atom-crossing matches left: nothing to replace
    s = stateOf("a $x$ b", "a.*b", { regexp: true });
    expect(replaceAllTr(s, "gone")).toBeNull();
    expect(replaceCurrentTr(s, "gone")).toBeNull();
    // a hard break is an inline atom too
    const p = schema.nodes.paragraph.create(null, [
      schema.text("a"),
      schema.nodes.hardBreak.create(),
      schema.text("b"),
    ]);
    s = EditorState.create({ doc: schema.nodes.doc.create(null, [p]), plugins: [searchPlugin()] });
    s = s.apply(s.tr.setMeta(searchKey, query("a.b", { regexp: true })));
    expect(ranges(s)).toHaveLength(1);
    expect(replaceAllTr(s, "x")).toBeNull();
    // raw HTML keeps its source in attrs: the matcher never reads it
    s = stateOf("<div>zebra</div>\n\nzebra", "zebra");
    s = s.apply(replaceAllTr(s, "horse")!.tr);
    expect(mdOf(s)).toBe("<div>zebra</div>\n\nhorse");
  });

  it("a zero-length regex match is not a match", () => {
    const s = stateOf("abc", "x*", { regexp: true });
    expect(ranges(s)).toEqual([]);
    expect(replaceAllTr(s, "!")).toBeNull();
  });

  it("is one undo step, and an earlier edit survives the undo", () => {
    let s = stateOf("zebra one zebra", "zebra");
    s = s.apply(s.tr.insertText("!", s.doc.content.size - 1));
    s = s.apply(closeHistory(replaceAllTr(s, "horse")!.tr));
    expect(texts(s)).toBe("horse one horse!");
    undo(s, (tr) => {
      s = s.apply(tr);
    });
    expect(texts(s)).toBe("zebra one zebra!");
    expect(ranges(s)).toEqual(fullRanges(s));
  });

  it("collapses a selected match and marks the transaction as a find", () => {
    let s = stateOf("zebra one zebra", "zebra");
    s = selectRange(s, 1, 6);
    const r = replaceAllTr(s, "ox")!;
    expect(r.tr.getMeta(FIND_META)).toBe(true);
    s = s.apply(r.tr);
    expect(s.selection.empty).toBe(true);
    expect(s.selection.from).toBe(1);
  });
});

describe("replace", () => {
  it("replaces the selected match and selects the next", () => {
    let s = stateOf("zebra one zebra two zebra", "zebra");
    const [m1, m2, m3] = ranges(s);
    s = selectRange(s, m2[0], m2[1]);
    const r = replaceCurrentTr(s, "ox")!;
    expect(r.tr.getMeta(FIND_META)).toBe(true);
    s = s.apply(r.tr);
    expect(texts(s)).toBe("zebra one ox two zebra");
    // the third match, shifted left by 3
    expect([s.selection.from, s.selection.to]).toEqual([m3[0] - 3, m3[1] - 3]);
    // the last one wraps to the first
    s = s.apply(replaceCurrentTr(s, "ox")!.tr);
    expect(texts(s)).toBe("zebra one ox two ox");
    expect([s.selection.from, s.selection.to]).toEqual(m1);
    // the only match left: the cursor lands after the replacement
    s = s.apply(replaceCurrentTr(s, "ox")!.tr);
    expect(texts(s)).toBe("ox one ox two ox");
    expect(s.selection.empty).toBe(true);
    expect(s.selection.from).toBe(m1[0] + 2);
    expect(replaceCurrentTr(s, "ox")).toBeNull();
  });

  it("a cursor touching a match replaces it; between matches, the next one", () => {
    // inside the first match: the counter calls it current, so it goes
    let s = stateOf("zebra one zebra", "zebra");
    s = selectRange(s, 3);
    s = s.apply(replaceCurrentTr(s, "ox")!.tr);
    expect(texts(s)).toBe("ox one zebra");
    // at the end of a match, as after typing it
    s = stateOf("zebra one zebra", "zebra");
    s = selectRange(s, 6);
    s = s.apply(replaceCurrentTr(s, "ox")!.tr);
    expect(texts(s)).toBe("ox one zebra");
    // between the two: the next one
    s = stateOf("zebra one zebra", "zebra");
    s = selectRange(s, 8);
    s = s.apply(replaceCurrentTr(s, "ox")!.tr);
    expect(texts(s)).toBe("zebra one ox");
  });

  it("a lone match the cursor sits inside is found after the wrap", () => {
    let s = stateOf("one zebra", "zebra");
    s = selectRange(s, 8, 9); // a ranged selection inside the only match
    s = s.apply(replaceCurrentTr(s, "ox")!.tr);
    expect(texts(s)).toBe("one ox");
  });

  it("the wrap never cuts the cursor's block, so a boundary regex can't match at the cut", () => {
    // `foo\b` has no match in "foobar"; a wrap bounded at the cursor saw "foo"
    const s = selectRange(stateOf("foobar", "foo\\b", { regexp: true }), 4);
    expect(ranges(s)).toEqual([]);
    expect(replaceCurrentTr(s, "x")).toBeNull();
  });

  it("vim: a collapsed cursor on a match start replaces that match", () => {
    let s = stateOf("zebra one zebra", "zebra");
    s = selectRange(s, 1);
    s = s.apply(replaceCurrentTr(s, "ox")!.tr);
    expect(texts(s)).toBe("ox one zebra");
    // the next match is selected, and FIND_META lets vim park on its start
    expect([s.selection.from, s.selection.to]).toEqual([8, 13]);
  });

  it("never matches its own replacement", () => {
    let s = stateOf("a b a", "a");
    s = selectRange(s, 1, 2);
    s = s.apply(replaceCurrentTr(s, "aa")!.tr);
    expect(texts(s)).toBe("aa b a");
    // the selection is on the second ORIGINAL match, not inside "aa"
    expect([s.selection.from, s.selection.to]).toEqual([6, 7]);
  });

  it("keeps marks and expands regex groups", () => {
    let s = stateOf("**big zebra**", "z(eb)ra", { regexp: true });
    s = s.apply(replaceCurrentTr(s, "$1")!.tr);
    expect(mdOf(s)).toBe("**big eb**");
  });
});

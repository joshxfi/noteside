// find.ts — in-note find, one engine for every surface: Mod-f's bar, vim's
// `/`, `n/N`, `*`/`#`, and `:noh`. prosemirror-search (MIT, ProseMirror org)
// supplies the MATCHER (SearchQuery); the plugin that holds the query and
// paints the highlights is ours, because the stock one rebuilds every match
// decoration from a full-document scan on EVERY doc change — and the query
// PERSISTS after the bar closes (hlsearch parity: F3 keeps cycling until the
// highlights are cleared), so a common query in a long note taxed each
// keystroke by O(matches): ~31ms at 10k lines / 4.5k matches, measured.
//
// This plugin maps the existing decorations through the transaction and
// rescans only the textblocks a step touched. Exact, because a match never
// spans a textblock (the matcher scans per textblock), so text outside the
// touched blocks keeps exactly the matches it had — the same argument the
// word counter (word-count.ts) makes for words. find.test.ts pins
// `incremental === full rebuild` over real transactions, fuzz included.
//
// Replace lives here too (replaceCurrentTr / replaceAllTr are state-pure; the
// editor wrappers dispatch them). The replacement text never enters the
// plugin's query, so typing it does no work in the document.
import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Mark, type Node as PMNode, Slice } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { StepMap } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { SearchQuery, type SearchResult } from "prosemirror-search";

/** Set on every transaction findNext/findPrev and the replace commands
 *  dispatch. The vim layer needs
 *  to tell a find's ranged selection (the match) from a mouse drag: in normal
 *  mode a drag IS visual mode, but `/foo<CR>` and `n` must park the cursor on
 *  the match start and stay normal — the CM-era behavior, and vim's. */
export const FIND_META = "nsFind";

// prosemirror-search's class names, so styles.css's rules keep applying.
const MATCH_CLASS = "ProseMirror-search-match";
const ACTIVE_CLASS = "ProseMirror-active-search-match";

export interface SearchPluginState {
  query: SearchQuery;
  /** Every match, plain-classed. The source of truth findCounts reads. */
  matches: DecorationSet;
  /** What the view paints: `matches` with the selected match re-classed
   *  active (a find selects the whole match, and that one is lit stronger). */
  deco: DecorationSet;
}

export const searchKey = new PluginKey<SearchPluginState>("nsSearch");

/** The find bar's options. They live on the plugin's query, so a reopened bar
 *  shows the options the lit highlights were found with. */
export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
}

export const DEFAULT_FIND_OPTIONS: FindOptions = {
  caseSensitive: false,
  wholeWord: false,
  regexp: false,
};

/** A zero-length regex match (`^`, `a*`) is not a match. It would paint
 *  nothing, count as one, and replace as an insertion. */
const nonEmpty = (_state: EditorState, r: SearchResult) => r.to > r.from;

/** Every query is built here. `literal` stays on in every mode: it only turns
 *  off `\n`-style unquoting, so a newline can never reach a paragraph. */
export function makeQuery(text: string, opts: Partial<FindOptions> = {}): SearchQuery {
  const o = { ...DEFAULT_FIND_OPTIONS, ...opts };
  return new SearchQuery({
    search: text,
    literal: true,
    caseSensitive: o.caseSensitive,
    wholeWord: o.wholeWord,
    regexp: o.regexp,
    filter: nonEmpty,
  });
}

const emptyQuery = () => makeQuery("");

/** Every match in the textblocks inside [from, to], in document order.
 *  Callers pass textblock-aligned bounds, so no match is cut by the range.
 *
 *  Each textblock is searched inside a one-block document. The matcher walks
 *  down from the root on every findNext call, visiting each top-level block
 *  before the position, so scanning a whole note through the real document
 *  cost O(matches × blocks): ~100ms for 8k matches in 4k paragraphs, and
 *  ~640ms for a regex like `x*` that the empty-match filter rejects at every
 *  character (measured). A one-block document makes each call O(1) to reach
 *  its block. The results are the same: the matcher reads one textblock at a
 *  time, and whole-word checks look only at that block's own text. */
function eachMatch(
  state: EditorState,
  query: SearchQuery,
  from: number,
  to: number,
  f: (r: SearchResult) => void,
): void {
  if (!query.valid) return;
  const { doc } = state;
  doc.nodesBetween(from, to, (block, pos) => {
    if (!block.isTextblock) return true;
    const off = pos; // block content starts at off + 1, as in the one-block doc
    const one = { doc: doc.type.create(null, block) } as EditorState;
    const end = Math.min(to, pos + block.nodeSize - 1) - off;
    for (let at = Math.max(from, pos + 1) - off; ;) {
      const r = query.findNext(one, at, end);
      if (!r) break;
      f({ ...r, from: r.from + off, to: r.to + off, matchStart: r.matchStart + off });
      at = Math.max(r.to, at + 1); // never loop on a zero-length match
    }
    return false;
  });
}

/** Every match inside [from, to] as plain decorations. */
function scanMatches(state: EditorState, query: SearchQuery, from: number, to: number) {
  const out: Decoration[] = [];
  eachMatch(state, query, from, to, (r) => {
    out.push(Decoration.inline(r.from, r.to, { class: MATCH_CLASS }));
  });
  return out;
}

function buildAll(state: EditorState, query: SearchQuery): DecorationSet {
  return DecorationSet.create(state.doc, scanMatches(state, query, 0, state.doc.content.size));
}

/** Widen a changed range to the textblocks it touches (a position that is not
 *  inside a textblock — between blocks, inside table structure — stays put:
 *  the boundary itself carries no text, and every textblock strictly inside
 *  the range is covered whole). */
function widenToTextblocks(doc: PMNode, from: number, to: number): [number, number] {
  const size = doc.content.size;
  const $from = doc.resolve(Math.max(0, Math.min(from, size)));
  const $to = doc.resolve(Math.max(0, Math.min(to, size)));
  return [
    $from.parent.isTextblock ? $from.start() : $from.pos,
    $to.parent.isTextblock ? $to.end() : $to.pos,
  ];
}

/** Past this many steps, updateMatches rescans the whole document. Mapping
 *  every step's ranges through the steps after it is O(steps²), and Replace
 *  all makes one step per textblock it touches. A full rescan is exact. */
export const FULL_RESCAN_STEPS = 64;

/** The doc-changed path: map, then rescan only what each step touched. */
function updateMatches(
  prev: DecorationSet,
  tr: {
    steps: readonly { getMap(): { forEach: StepMapForEach } }[];
    mapping: MappingLike;
    doc: PMNode;
  },
  state: EditorState,
  query: SearchQuery,
): DecorationSet {
  const doc = tr.doc;
  if (tr.steps.length > FULL_RESCAN_STEPS) return buildAll(state, query);
  // Each step's changed ranges, brought to final-doc coordinates (step i's
  // own coordinates live in tr.docs[i+1]) and widened to whole textblocks.
  const touched: [number, number][] = [];
  for (let i = 0; i < tr.steps.length; i++) {
    const rest = tr.mapping.slice(i + 1);
    tr.steps[i].getMap().forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      touched.push(widenToTextblocks(doc, rest.map(newStart, -1), rest.map(newEnd, 1)));
    });
  }
  if (touched.length === 0) return prev; // a mark-only step: no text moved
  let set = prev.map(tr.mapping as never, doc);
  if (!query.valid) return set;
  for (const [from, to] of touched) {
    const stale = set.find(from, to);
    if (stale.length) set = set.remove(stale);
    const fresh = scanMatches(state, query, from, to);
    if (fresh.length) set = set.add(doc, fresh);
  }
  return set;
}

type StepMapForEach = (
  f: (oldStart: number, oldEnd: number, newStart: number, newEnd: number) => void,
) => void;
interface MappingLike {
  slice(from: number): { map(pos: number, assoc?: number): number };
}

/** `matches` with the exactly-selected match re-classed active. */
function withActive(matches: DecorationSet, state: EditorState): DecorationSet {
  const sel = state.selection;
  if (sel.empty) return matches;
  const hit = matches.find(sel.from, sel.to).find((d) => d.from === sel.from && d.to === sel.to);
  if (!hit) return matches;
  return matches
    .remove([hit])
    .add(state.doc, [Decoration.inline(hit.from, hit.to, { class: ACTIVE_CLASS })]);
}

export function searchPlugin(): Plugin<SearchPluginState> {
  return new Plugin<SearchPluginState>({
    key: searchKey,
    state: {
      init: () => ({
        query: emptyQuery(),
        matches: DecorationSet.empty,
        deco: DecorationSet.empty,
      }),
      apply(tr, prev, _old, state) {
        const set = tr.getMeta(searchKey) as SearchQuery | undefined;
        if (set) {
          const matches = buildAll(state, set);
          return { query: set, matches, deco: withActive(matches, state) };
        }
        if (!tr.docChanged && !tr.selectionSet) return prev;
        const matches = tr.docChanged
          ? updateMatches(prev.matches, tr, state, prev.query)
          : prev.matches;
        return { query: prev.query, matches, deco: withActive(matches, state) };
      },
    },
    props: {
      decorations: (state) => searchKey.getState(state)?.deco,
    },
  });
}

export const Find = Extension.create({
  name: "nsFind",
  addProseMirrorPlugins() {
    return [searchPlugin()];
  },
});

export function setFindQuery(editor: Editor, text: string, opts: Partial<FindOptions> = {}): void {
  editor.view.dispatch(editor.state.tr.setMeta(searchKey, makeQuery(text, opts)));
}

/** Empty the query, which clears the highlights, and keep its options. */
export function clearFind(editor: Editor): void {
  setFindQuery(editor, "", currentFindOptions(editor));
}

export function currentFindQuery(editor: Editor): string {
  return searchKey.getState(editor.state)?.query.search ?? "";
}

export function currentFindOptions(editor: Editor): FindOptions {
  const q = searchKey.getState(editor.state)?.query;
  if (!q) return { ...DEFAULT_FIND_OPTIONS };
  return { caseSensitive: q.caseSensitive, wholeWord: q.wholeWord, regexp: q.regexp };
}

/** prosemirror-search's findNext/findPrev (wrapping), re-homed so the
 *  transaction carries FIND_META and so vim can search from PAST the cursor:
 *  the vim cursor sits collapsed ON a match start after every find, and the
 *  stock command searches from `selection.to`, which would re-find that same
 *  match forever (`n` stuck). `skipCurrent` starts one past a collapsed
 *  caret — vim's own rule (`/pat` from ON a match goes to the NEXT one); a
 *  ranged selection (the non-vim highlighted match) is unaffected. */
function findCommand(editor: Editor, dir: 1 | -1, skipCurrent: boolean): boolean {
  const { state, view } = editor;
  const q = searchKey.getState(state)?.query;
  if (!q?.valid) return false;
  const { from, to, empty } = state.selection;
  const end = state.doc.content.size;
  // The wrap passes scan the WHOLE document. Bounding them at the cursor cut
  // the cursor's textblock there, which missed a lone match the cursor sits
  // inside and let a regex like `foo\b` match at the cut.
  let next;
  if (dir > 0) {
    const start = skipCurrent && empty ? from + 1 : to;
    // a lone match under the cursor wraps onto itself (vim re-finds it)
    next = q.findNext(state, start, end) ?? q.findNext(state, 0, end);
  } else {
    next = q.findPrev(state, from, 0) ?? q.findPrev(state, end, 0);
  }
  if (!next) return false;
  view.dispatch(
    state.tr
      .setSelection(TextSelection.create(state.doc, next.from, next.to))
      .scrollIntoView()
      .setMeta(FIND_META, true),
  );
  return true;
}

export function findNext(editor: Editor, skipCurrent = false): boolean {
  return findCommand(editor, 1, skipCurrent);
}

export function findPrev(editor: Editor): boolean {
  return findCommand(editor, -1, false);
}

/** [current 1-based match index (0 = none active), total matches]. */
export function findCounts(editor: Editor): [number, number] {
  const set = searchKey.getState(editor.state)?.matches ?? DecorationSet.empty;
  const decos = set.find();
  const { from } = editor.state.selection;
  let current = 0;
  decos.forEach((d, i) => {
    if (current === 0 && d.from <= from && from <= d.to) current = i + 1;
  });
  return [current, decos.length];
}

// ── replace ──────────────────────────────────────────────────────────────

/** True when [from, to] holds text only. The matcher reads an inline atom
 *  (inline math, a footnote reference, an image, a hard break) as U+FFFC, so
 *  a regex like `a.b` can match across one, and replacing that match would
 *  delete the atom. Block atoms (math blocks, raw HTML and source chips) keep
 *  their source in attrs, so the matcher never reads inside them. */
export function isTextOnly(doc: PMNode, from: number, to: number): boolean {
  let ok = true;
  doc.nodesBetween(from, to, (node) => {
    if (!ok) return false;
    if (node.isInline && !node.isText) ok = false;
    return ok;
  });
  return ok;
}

/** The text a match becomes. Plain mode inserts the replacement as typed. In
 *  regex mode `$1`…`$99`, `$<name>`, `$&` and `$$` expand the way
 *  String.prototype.replace expands them. prosemirror-search's own
 *  getReplacements expands `$` in plain mode too, and drops a leading `$$`. */
export function expandReplacement(
  query: SearchQuery,
  result: SearchResult,
  replace: string,
): string {
  const m = result.match;
  if (!query.regexp || !m) return replace;
  return replace.replace(/\$(\$|&|<([^>]*)>|\d{1,2})/g, (all, tok: string, name?: string) => {
    if (tok === "$") return "$";
    if (tok === "&") return m[0];
    if (name !== undefined) return m.groups ? (m.groups[name] ?? "") : all;
    // `$12` is group 12 when there is one, else group 1 and a literal "2"
    if (tok.length === 2 && +tok > 0 && +tok < m.length) return m[+tok] ?? "";
    const n = +tok[0];
    return n > 0 && n < m.length ? (m[n] ?? "") + tok.slice(1) : all;
  });
}

/** The marks a replacement carries: the marks of the match's first character
 *  (minus a non-inclusive mark that ends inside the match), so text replaced
 *  inside a bold run stays bold. */
function marksFor(doc: PMNode, r: SearchResult): readonly Mark[] {
  return doc.resolve(r.from).marksAcross(doc.resolve(r.to)) ?? Mark.none;
}

/** The first match that `accept` takes, starting at `from` and wrapping to
 *  the document start. Both passes scan to the document end: a pass bounded
 *  at `from` would cut that textblock there, missing a match that spans
 *  `from` and letting a regex like `foo\b` match at the cut. */
function nextAccepted(
  state: EditorState,
  q: SearchQuery,
  from: number,
  accept: (r: SearchResult) => boolean,
): SearchResult | null {
  const end = state.doc.content.size;
  for (let pos = from; ;) {
    const r = q.findNext(state, pos, end);
    if (!r) break;
    if (accept(r)) return r;
    pos = Math.max(r.to, pos + 1);
  }
  for (let pos = 0; ;) {
    const r = q.findNext(state, pos, end);
    if (!r || r.from >= from) break; // the first pass covered the rest
    if (accept(r)) return r;
    pos = Math.max(r.to, pos + 1);
  }
  return null;
}

/** The match the selection marks as current, the one the bar's counter
 *  numbers: exactly the selected range, or the first match a collapsed cursor
 *  touches (where a find leaves the vim cursor, or the end of a match just
 *  typed). The cursor's textblock is scanned from its start, the way the
 *  highlights scan it. */
function currentMatch(state: EditorState, q: SearchQuery): SearchResult | null {
  const { from, to, empty, $from } = state.selection;
  if (!$from.parent.isTextblock) return null;
  const end = $from.end();
  for (let pos = $from.start(); ;) {
    const r = q.findNext(state, pos, end);
    if (!r || r.from > from) return null;
    if (empty ? r.to >= from : r.from === from && r.to === to) return r;
    pos = Math.max(r.to, pos + 1);
  }
}

export interface ReplaceResult {
  tr: Transaction;
  /** How many matches were replaced. */
  count: number;
}

/** Replace the current match and select the next one. With no current match,
 *  or one that crosses an atom, the next replaceable match after the
 *  selection is replaced instead, so every Replace replaces something. The
 *  next match is found in the OLD document, so a replacement that contains
 *  the query is never matched again. */
export function replaceCurrentTr(state: EditorState, replace: string): ReplaceResult | null {
  const q = searchKey.getState(state)?.query;
  if (!q?.valid) return null;
  const ok = (r: SearchResult) => isTextOnly(state.doc, r.from, r.to);
  const cur = currentMatch(state, q);
  const target =
    cur && ok(cur) ? cur : nextAccepted(state, q, cur ? cur.to : state.selection.from, ok);
  if (!target) return null;
  const tr = state.tr;
  const text = expandReplacement(q, target, replace);
  if (text) {
    tr.replaceWith(target.from, target.to, state.schema.text(text, marksFor(state.doc, target)));
  } else {
    tr.delete(target.from, target.to);
  }
  const after = nextAccepted(state, q, target.to, (r) => r.from !== target.from && ok(r));
  const sel = after
    ? TextSelection.create(tr.doc, tr.mapping.map(after.from), tr.mapping.map(after.to))
    : TextSelection.create(tr.doc, tr.mapping.map(target.to));
  tr.setSelection(sel).scrollIntoView().setMeta(FIND_META, true);
  return { tr, count: 1 };
}

/** Past this many touched textblocks, Replace all rewrites the run of
 *  top-level blocks they sit in as ONE step, instead of one step per
 *  textblock. Plugins that work per step grow with the step count: Tiptap's
 *  autolink and the code highlighter read getChangedRanges, and the search
 *  highlights map each step through the rest. A step per block cost ~45ms at
 *  800 paragraphs and seconds at 10k (measured); one step costs one pass. */
export const ONE_STEP_BLOCKS = 32;

/** The new content of one touched textblock: [from, to] becomes `content`. */
interface BlockEdit {
  from: number;
  to: number;
  content: Fragment;
}

/** `node` with each edited textblock rewritten; untouched subtrees are
 *  returned as-is, so the view keeps their DOM. `start` is the position just
 *  inside `node`. */
function rewrite(node: PMNode, start: number, edits: Map<number, BlockEdit>): PMNode {
  if (node.isTextblock) {
    const e = edits.get(start);
    if (!e) return node;
    const c = node.content;
    return node.copy(
      c
        .cut(0, e.from - start)
        .append(e.content)
        .append(c.cut(e.to - start)),
    );
  }
  if (node.isLeaf) return node;
  const kids: PMNode[] = [];
  let changed = false;
  node.forEach((child, offset) => {
    const next = rewrite(child, start + offset + 1, edits);
    if (next !== child) changed = true;
    kids.push(next);
  });
  return changed ? node.copy(Fragment.fromArray(kids)) : node;
}

/** Replace every replaceable match in ONE transaction, so one undo step. */
export function replaceAllTr(
  state: EditorState,
  replace: string,
  oneStepBlocks = ONE_STEP_BLOCKS,
): ReplaceResult | null {
  const q = searchKey.getState(state)?.query;
  if (!q?.valid) return null;
  const { doc } = state;
  // Matches grouped by textblock, in document order. This is the same scan
  // the highlights come from.
  const blocks: SearchResult[][] = [];
  eachMatch(state, q, 0, doc.content.size, (r) => {
    if (!isTextOnly(doc, r.from, r.to)) return;
    const last = blocks[blocks.length - 1];
    if (last && last[0].matchStart === r.matchStart) last.push(r);
    else blocks.push([r]);
  });
  if (blocks.length === 0) return null;

  const edits = new Map<number, BlockEdit>();
  // [start, oldSize, newSize] per match, to place the cursor afterwards
  const moves: number[] = [];
  let count = 0;
  for (const ms of blocks) {
    const $start = doc.resolve(ms[0].from);
    const block = $start.parent;
    const start = $start.start();
    let content = Fragment.empty;
    let cur = ms[0].from;
    for (const r of ms) {
      content = content.append(block.content.cut(cur - start, r.from - start));
      const text = expandReplacement(q, r, replace);
      if (text) content = content.append(Fragment.from(state.schema.text(text, marksFor(doc, r))));
      moves.push(r.from, r.to - r.from, text.length);
      cur = r.to;
    }
    edits.set(start, { from: ms[0].from, to: cur, content });
    count += ms.length;
  }

  const tr = state.tr;
  if (blocks.length <= oneStepBlocks) {
    // Back to front, so the positions still to come stay valid unmapped.
    const list = [...edits.values()];
    for (let i = list.length - 1; i >= 0; i--) {
      tr.replace(list[i].from, list[i].to, new Slice(list[i].content, 0, 0));
    }
  } else {
    const $first = doc.resolve(blocks[0][0].from);
    const first = $first.index(0);
    const last = doc.resolve(blocks[blocks.length - 1][0].from).index(0);
    const from = $first.posAtIndex(first, 0);
    const kids: PMNode[] = [];
    let at = from;
    for (let i = first; i <= last; i++) {
      const child = doc.child(i);
      kids.push(rewrite(child, at + 1, edits));
      at += child.nodeSize;
    }
    tr.replaceWith(from, at, Fragment.fromArray(kids));
  }
  // The cursor stays where it was relative to the text around it (the one
  // big step would map it to the end of its range). A selected match is
  // gone, so a range collapses instead of selecting the new text.
  const sel = state.selection;
  const caret = new StepMap(moves).map(sel.empty ? sel.head : sel.from, -1);
  tr.setSelection(Selection.near(tr.doc.resolve(caret)));
  tr.setMeta(FIND_META, true);
  return { tr, count };
}

/** A replace is its own undo step. closeHistory starts a fresh group, and the
 *  sealing no-op keeps the next edit out of it: vim raises newGroupDelay to
 *  30s, so without the seal the next insert session would merge in. */
function dispatchReplace(editor: Editor, tr: Transaction): void {
  editor.view.dispatch(closeHistory(tr));
  editor.view.dispatch(closeHistory(editor.state.tr));
}

/** Replace the current match and select the next. False when nothing matched. */
export function replaceCurrent(editor: Editor, replace: string): boolean {
  const r = replaceCurrentTr(editor.state, replace);
  if (!r) return false;
  dispatchReplace(editor, r.tr);
  return true;
}

/** Replace every match. Returns how many were replaced. */
export function replaceAll(editor: Editor, replace: string): number {
  const r = replaceAllTr(editor.state, replace);
  if (!r) return 0;
  dispatchReplace(editor, r.tr);
  return r.count;
}

// turn-into.ts — "Turn into": convert the caret's block, or every block the
// selection touches, to another block type. STATE-pure (EditorState in,
// Transaction out) like block-ops.ts, so turn-into.test.ts drives it against
// the app's real schema and checks every result through save and reopen.
//
// The unit converted is the BLOCK, Notion's sense of it:
// - a list item (its first paragraph is the item's text; nested content
//   stays with it),
// - a quote or a callout as a whole,
// - else the top-level block.
// A range widens to sibling units, the way block-ops.ts moves blocks.
//
// Rules a user would notice, each pinned by a test:
// - A list turned into another list kind retypes the WHOLE list. A list's
//   kind belongs to the list in markdown, and one numbered item cut out of a
//   bullet list would leave three lists where the user saw one.
// - A list item turned into text, a heading, a quote or code splits its list
//   around the result; numbering continues in the part after it.
// - Quote and callout swap their wrapper and keep their content.
// - Code joins the converted text into ONE code block, one line per block,
//   with inline math, footnote references and line breaks written as their
//   markdown source. Marks are dropped: code holds plain text.
// - Code turned into anything else gives one block per non-empty line.
// - A heading gets no line breaks (an ATX heading is one line): each becomes
//   a space.
// - Nothing in a table changes type, and a range that holds a block with no
//   text to convert (a table, math, a divider, an image, raw HTML) is refused
//   whole rather than converted in part.
// - A new list joins a neighbouring list of the same kind, as it would on
//   reopen.
import { Fragment, type Node as PMNode, type Schema } from "@tiptap/pm/model";
import {
  AllSelection,
  NodeSelection,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { canJoin } from "@tiptap/pm/transform";
import { CALLOUT_KINDS, type CalloutKind } from "./callout";

export type TurnTarget =
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "blockquote"
  | "codeBlock"
  | `callout-${CalloutKind}`;

export type TurnResult =
  | { tr: Transaction }
  /** `table`: the selection is in a table. `unsupported`: it holds a block
   *  with no text to convert. */
  | { error: "table" | "unsupported" };

const LISTS = new Set(["bulletList", "orderedList", "taskList"]);
const ITEMS = new Set(["listItem", "taskItem"]);
const WRAPS = new Set(["blockquote", "callout"]);
const TEXTS = new Set(["paragraph", "heading", "codeBlock"]);
const TABLE = new Set(["table", "tableRow", "tableCell", "tableHeader"]);

const isList = (n: PMNode) => LISTS.has(n.type.name);
const isItem = (n: PMNode) => ITEMS.has(n.type.name);
const isWrap = (n: PMNode) => WRAPS.has(n.type.name);

function calloutKind(target: TurnTarget): CalloutKind | null {
  if (!target.startsWith("callout-")) return null;
  const kind = target.slice("callout-".length) as CalloutKind;
  return CALLOUT_KINDS.includes(kind) ? kind : null;
}

function headingLevel(target: TurnTarget): number | null {
  const m = /^heading([1-3])$/.exec(target);
  return m ? Number(m[1]) : null;
}

/** The type a unit has now, or null when no target describes it (a level 4
 *  heading). `parent` is the unit's parent, which names a list item's kind. */
function unitType(node: PMNode, parent: PMNode): TurnTarget | null {
  switch (node.type.name) {
    case "paragraph":
      return "paragraph";
    case "heading": {
      const level = node.attrs.level as number;
      return level >= 1 && level <= 3 ? (`heading${level}` as TurnTarget) : null;
    }
    case "codeBlock":
      return "codeBlock";
    case "listItem":
    case "taskItem":
      return parent.type.name as TurnTarget;
    case "bulletList":
    case "orderedList":
    case "taskList":
      return node.type.name as TurnTarget;
    case "blockquote":
      return "blockquote";
    case "callout":
      return `callout-${node.attrs.kind as CalloutKind}`;
    default:
      return null;
  }
}

/** The units the selection covers: siblings first..last of `parent`, whose
 *  content starts at `start`. */
interface Units {
  parent: PMNode;
  start: number;
  first: number;
  last: number;
  /** Depth of `parent` (0 for the doc). */
  depth: number;
}

/** Depths at which `$pos` has a unit: each list item, quote and callout
 *  around it, and its top-level block. Deepest first. */
function unitDepths($pos: ReturnType<PMNode["resolve"]>): number[] {
  const out: number[] = [];
  for (let d = $pos.depth; d >= 1; d--) {
    const n = $pos.node(d);
    if (d === 1 || isItem(n) || isWrap(n)) out.push(d);
  }
  return out;
}

function inTable($pos: ReturnType<PMNode["resolve"]>): boolean {
  for (let d = $pos.depth; d >= 1; d--) if (TABLE.has($pos.node(d).type.name)) return true;
  return false;
}

function unitsOf(state: EditorState): Units | "table" | null {
  const sel = state.selection;
  const doc = state.doc;
  if (sel instanceof AllSelection) {
    return { parent: doc, start: 0, first: 0, last: doc.childCount - 1, depth: 0 };
  }
  if (sel instanceof NodeSelection && sel.node.isBlock) {
    const $at = sel.$from;
    if (inTable($at) || TABLE.has(sel.node.type.name)) return "table";
    return {
      parent: $at.parent,
      start: $at.start(),
      first: $at.index(),
      last: $at.index(),
      depth: $at.depth,
    };
  }
  const $from = sel.$from;
  const $to = sel.$to;
  if (inTable($from) || inTable($to)) return "table";
  if ($from.depth < 1 || $to.depth < 1) return null;
  const toDepths = new Set(unitDepths($to));
  for (const d of unitDepths($from)) {
    if (!toDepths.has(d) || $to.start(d - 1) !== $from.start(d - 1)) continue;
    return {
      parent: $from.node(d - 1),
      start: $from.start(d - 1),
      first: $from.index(d - 1),
      last: $to.index(d - 1),
      depth: d - 1,
    };
  }
  return null;
}

/** The block type at the selection: its first unit's, for the toolbar's
 *  label and the picker's current row. Null in a table or on a block no
 *  target describes. */
export function blockTypeAt(state: EditorState): TurnTarget | null {
  const units = unitsOf(state);
  if (!units || units === "table") return null;
  return unitType(units.parent.child(units.first), units.parent);
}

/** Why "Turn into" can't act on the selection at all, or null when it may
 *  (a block with no text inside a range is found only when converting). */
export function turnIntoRefusal(state: EditorState): "table" | "unsupported" | null {
  const units = unitsOf(state);
  if (units === "table") return "table";
  return units ? null : "unsupported";
}

// ── converting ──────────────────────────────────────────────────────────

/** One converted line of text: a lead textblock and the blocks that hang
 *  under it (a list item's nested list, its second paragraph). */
interface Entry {
  lead: PMNode;
  rest: PMNode[];
  checked: boolean;
}

/** Flatten units into entries, or null when one holds a block with no text
 *  to convert. */
function entriesOf(nodes: readonly PMNode[]): Entry[] | null {
  const out: Entry[] = [];
  const walk = (node: PMNode): boolean => {
    if (TEXTS.has(node.type.name)) {
      out.push({ lead: node, rest: [], checked: false });
      return true;
    }
    if (isItem(node)) {
      const rest: PMNode[] = [];
      for (let i = 1; i < node.childCount; i++) rest.push(node.child(i));
      out.push({ lead: node.firstChild!, rest, checked: !!node.attrs.checked });
      return true;
    }
    if (isList(node) || isWrap(node)) {
      for (let i = 0; i < node.childCount; i++) if (!walk(node.child(i))) return false;
      return true;
    }
    return false;
  };
  for (const n of nodes) if (!walk(n)) return null;
  return out;
}

/** The markdown source of an inline leaf, for text that goes into code. */
function leafSource(node: PMNode): string {
  switch (node.type.name) {
    case "hardBreak":
      return "\n";
    case "inlineMath":
      return `$${(node.attrs.latex as string) ?? ""}$`;
    case "footnoteRef":
      return `[^${(node.attrs.label as string) ?? ""}]`;
    default:
      return node.textContent;
  }
}

/** A textblock's text as code: its characters plus its leaves' sources. */
function codeText(node: PMNode): string {
  if (node.type.spec.code) return node.textContent;
  return node.textBetween(0, node.content.size, "\n", leafSource);
}

/** Where a selection end goes: an old textblock (by identity) and the
 *  offset in it, mapped to a new textblock and offset. */
type Track = Map<PMNode, (offset: number) => { node: PMNode; offset: number }>;

/** `content` with every hard break replaced by a space (a heading is one
 *  line). */
function withoutBreaks(schema: Schema, content: Fragment): Fragment {
  let changed = false;
  const nodes: PMNode[] = [];
  content.forEach((n) => {
    if (n.type.name === "hardBreak") {
      changed = true;
      nodes.push(schema.text(" ", []));
    } else nodes.push(n);
  });
  return changed ? Fragment.fromArray(nodes) : content;
}

/** Retype one lead to a paragraph or heading (`level`), splitting a code
 *  block into one block per non-empty line. */
function retext(schema: Schema, lead: PMNode, level: number | null, track: Track): PMNode[] {
  const make = (content: Fragment) =>
    level === null
      ? schema.nodes.paragraph.create(null, content)
      : schema.nodes.heading.create({ level }, withoutBreaks(schema, content));
  if (!lead.type.spec.code) {
    const node = make(lead.content);
    // A break → space swap keeps offsets: both are one position wide.
    track.set(lead, (offset) => ({ node, offset }));
    return [node];
  }
  const text = lead.textContent;
  const lines: { node: PMNode; from: number; to: number }[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    if (line.trim()) {
      lines.push({ node: make(Fragment.from(schema.text(line))), from: at, to: at + line.length });
    }
    at += line.length + 1;
  }
  if (!lines.length) lines.push({ node: make(Fragment.empty), from: 0, to: text.length });
  track.set(lead, (offset) => {
    const hit = lines.find((l) => offset <= l.to) ?? lines[lines.length - 1];
    return { node: hit.node, offset: Math.max(0, Math.min(offset - hit.from, hit.to - hit.from)) };
  });
  return lines.map((l) => l.node);
}

/** Track every textblock inside `node` to itself (content carried over). */
function trackSame(node: PMNode, track: Track): void {
  if (node.isTextblock) {
    track.set(node, (offset) => ({ node, offset }));
    return;
  }
  node.descendants((n) => {
    if (n.isTextblock) {
      track.set(n, (offset) => ({ node: n, offset }));
      return false;
    }
    return true;
  });
}

/** A list of `type` from entries. Items keep their nested content. */
function buildList(schema: Schema, type: string, entries: Entry[], track: Track): PMNode {
  const itemType = type === "taskList" ? schema.nodes.taskItem : schema.nodes.listItem;
  const items: PMNode[] = [];
  for (const e of entries) {
    const leads = e.lead.type.name === "paragraph" ? [e.lead] : retext(schema, e.lead, null, track);
    if (e.lead.type.name === "paragraph") trackSame(e.lead, track);
    e.rest.forEach((r) => trackSame(r, track));
    leads.forEach((lead, i) => {
      const content = i === leads.length - 1 ? [lead, ...e.rest] : [lead];
      const attrs = itemType.name === "taskItem" ? { checked: e.checked } : null;
      items.push(itemType.create(attrs, content));
    });
  }
  return schema.nodes[type].create(null, items);
}

/** Retype a list node (and its items) to another list kind, keeping all
 *  nested content and an ordered list's start. */
function relist(schema: Schema, list: PMNode, type: string, track: Track): PMNode {
  const itemType = type === "taskList" ? schema.nodes.taskItem : schema.nodes.listItem;
  const items: PMNode[] = [];
  list.forEach((item) => {
    trackSame(item, track);
    const attrs = itemType.name === "taskItem" ? { checked: !!item.attrs.checked } : null;
    items.push(itemType.create(attrs, item.content));
  });
  const attrs = type === "orderedList" && list.type.name === "orderedList" ? list.attrs : null;
  return schema.nodes[type].create(attrs, items);
}

/** The nodes that replace `units` for `target`, or null when they can't. */
function convert(
  schema: Schema,
  units: PMNode[],
  target: TurnTarget,
  track: Track,
): PMNode[] | null {
  const kind = calloutKind(target);
  const level = headingLevel(target);

  // Wrappers only: swap the wrapper, keep the content.
  if ((kind || target === "blockquote") && units.every(isWrap)) {
    return units.map((u) => {
      trackSame(u, track);
      return kind
        ? schema.nodes.callout.create({ kind }, u.content)
        : schema.nodes.blockquote.create(null, u.content);
    });
  }
  // Lists only (the caller widened items to their list): retype each.
  if (LISTS.has(target) && units.every(isList)) {
    return units.map((u) => relist(schema, u, target, track));
  }

  const entries = entriesOf(units);
  if (!entries || !entries.length) return null;

  if (target === "codeBlock") {
    const lines: string[] = [];
    let at = 0;
    const starts = new Map<PMNode, number>();
    const add = (tb: PMNode) => {
      starts.set(tb, at);
      const text = codeText(tb);
      lines.push(text);
      at += text.length + 1;
    };
    for (const e of entries) {
      for (const n of [e.lead, ...e.rest]) {
        if (n.isTextblock) add(n);
        else {
          n.descendants((c) => {
            if (!c.isTextblock) return true;
            add(c);
            return false;
          });
        }
      }
    }
    const text = lines.join("\n");
    const node = schema.nodes.codeBlock.create(null, text ? schema.text(text) : null);
    for (const [tb, base] of starts) {
      // Offsets inside a source with leaves don't line up one-to-one; clamp
      // to the line, which is where the caret was.
      const len = codeText(tb).length;
      track.set(tb, (offset) => ({ node, offset: base + Math.min(offset, len) }));
    }
    return [node];
  }

  if (LISTS.has(target)) return [buildList(schema, target, entries, track)];

  if (kind || target === "blockquote") {
    const content: PMNode[] = [];
    for (const e of entries) {
      trackSame(e.lead, track);
      e.rest.forEach((r) => trackSame(r, track));
      content.push(e.lead, ...e.rest);
    }
    return [
      kind
        ? schema.nodes.callout.create({ kind }, content)
        : schema.nodes.blockquote.create(null, content),
    ];
  }

  // Text or a heading.
  const out: PMNode[] = [];
  for (const e of entries) {
    out.push(...retext(schema, e.lead, level, track));
    e.rest.forEach((r) => trackSame(r, track));
    out.push(...e.rest);
  }
  return out;
}

/** Markdown reads two adjacent lists of one kind as one list, so a new list
 *  next to its kind joins it now. */
function sameListKind(a: PMNode | null | undefined, b: PMNode | null | undefined): boolean {
  return !!a && !!b && isList(a) && a.type === b.type;
}

function joinAt(tr: Transaction, pos: number): void {
  const $pos = tr.doc.resolve(pos);
  if (sameListKind($pos.nodeBefore, $pos.nodeAfter) && canJoin(tr.doc, pos)) tr.join(pos);
}

/** The new position for an old selection end, through `track`. */
function mapEnd(
  state: EditorState,
  tr: Transaction,
  pos: number,
  track: Track,
  from: number,
  to: number,
): number | null {
  const $pos = state.doc.resolve(pos);
  const old = $pos.parent;
  const fn = track.get(old);
  if (!fn) return null;
  const { node, offset } = fn($pos.parentOffset);
  let found: number | null = null;
  tr.doc.nodesBetween(from, Math.min(to, tr.doc.content.size), (n, p) => {
    if (found !== null) return false;
    if (n === node) {
      found = p + 1 + Math.min(offset, n.content.size);
      return false;
    }
    return true;
  });
  return found;
}

/**
 * Turn the selection's blocks into `target` as ONE transaction. A target the
 * blocks already have yields a transaction with no steps. The caret (or the
 * range) stays on the same text in the converted blocks.
 */
export function turnIntoTr(state: EditorState, target: TurnTarget): TurnResult {
  const schema = state.schema;
  const found = unitsOf(state);
  if (found === "table") return { error: "table" };
  if (!found) return { error: "unsupported" };
  let units = found;

  // A list target over items converts their whole list (see the header).
  if (LISTS.has(target) && isList(units.parent) && units.depth >= 1) {
    const $at = state.doc.resolve(units.start);
    const d = units.depth;
    units = {
      parent: $at.node(d - 1),
      start: $at.start(d - 1),
      first: $at.index(d - 1),
      last: $at.index(d - 1),
      depth: d - 1,
    };
  }

  const { parent, first, last } = units;
  const nodes: PMNode[] = [];
  for (let i = first; i <= last; i++) nodes.push(parent.child(i));
  if (nodes.every((n) => unitType(n, parent) === target)) return { tr: state.tr };

  const track: Track = new Map();
  const made = convert(schema, nodes, target, track);
  if (!made) return { error: "unsupported" };

  let from = units.start;
  for (let i = 0; i < first; i++) from += parent.child(i).nodeSize;
  let to = from;
  for (const n of nodes) to += n.nodeSize;

  const tr = state.tr;
  let insertAt: number;
  let content = made;
  if (isList(parent) && !made.every(isItem)) {
    // Items turned into something else: split the list around them.
    const listPos = units.start - 1;
    const before = parent.copy(parent.content.cut(0, from - units.start));
    const afterItems = parent.content.cut(to - units.start);
    const start = parent.type.name === "orderedList" ? ((parent.attrs.start as number) ?? 1) : 1;
    const after =
      parent.type.name === "orderedList"
        ? parent.type.create({ ...parent.attrs, start: start + last + 1 }, afterItems)
        : parent.copy(afterItems);
    content = [
      ...(before.childCount ? [before] : []),
      ...made,
      ...(after.childCount ? [after] : []),
    ];
    const $list = state.doc.resolve(listPos);
    const index = $list.index();
    if (!$list.parent.canReplace(index, index + 1, Fragment.fromArray(content))) {
      return { error: "unsupported" };
    }
    tr.replaceWith(listPos, listPos + parent.nodeSize, content);
    insertAt = listPos;
  } else {
    if (!parent.canReplace(first, last + 1, Fragment.fromArray(made))) {
      return { error: "unsupported" };
    }
    tr.replaceWith(from, to, made);
    insertAt = from;
  }
  // Every boundary of the new stretch, its edges included: an item's nested
  // list can land next to the rest of a split list. Last first, so earlier
  // positions stay valid.
  const bounds = [insertAt];
  for (const n of content) bounds.push(bounds[bounds.length - 1] + n.nodeSize);
  const size = bounds[bounds.length - 1] - insertAt;
  for (let i = bounds.length - 1; i >= 0; i--) joinAt(tr, bounds[i]);

  // The replaced stretch, mapped through the joins only (step 0 is the
  // replace itself, which these positions already account for).
  const joins = tr.mapping.slice(1);
  const lo = joins.map(insertAt, -1);
  const hi = Math.min(tr.doc.content.size, joins.map(insertAt + size, 1));
  const sel = state.selection;
  let next: Selection | null = null;
  if (sel instanceof TextSelection) {
    const head = mapEnd(state, tr, sel.head, track, lo, hi);
    const anchor = sel.empty ? head : mapEnd(state, tr, sel.anchor, track, lo, hi);
    if (head !== null && anchor !== null) next = TextSelection.create(tr.doc, anchor, head);
  }
  if (!next) {
    // A node selection (the grip) or an end that didn't map: the caret goes
    // to the start of the first converted textblock.
    let at: number | null = null;
    tr.doc.nodesBetween(lo, hi, (n, p) => {
      if (at === null && n.isTextblock) at = p + 1;
      return at === null;
    });
    next =
      at !== null
        ? TextSelection.create(tr.doc, at)
        : Selection.near(tr.doc.resolve(Math.min(lo, tr.doc.content.size)), 1);
  }
  tr.setSelection(next);
  return { tr };
}

/** What a refused conversion tells the user. */
export const TURN_INTO_ERRORS: Record<"table" | "unsupported", string> = {
  table: "blocks in a table can't change type",
  unsupported: "this block can't change type",
};

/**
 * Convert on a live view as its own undo step: the change starts a fresh
 * history group (vim mode holds one open for 30s, plain typing for 500ms)
 * and a no-op after it seals the group, so typing on doesn't join it.
 * Returns the refusal, or null when it ran or had nothing to do.
 */
export function applyTurnInto(
  view: { state: EditorState; dispatch: (tr: Transaction) => void },
  target: TurnTarget,
): "table" | "unsupported" | null {
  const result = turnIntoTr(view.state, target);
  if ("error" in result) return result.error;
  if (!result.tr.docChanged) return null;
  view.dispatch(closeHistory(result.tr).scrollIntoView());
  view.dispatch(closeHistory(view.state.tr));
  return null;
}

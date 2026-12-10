// markdown-paste.ts — the pure half of the markdown-aware clipboard
// (clipboard.ts wires it into ProseMirror). No DOM: the heuristic is plain
// strings, and the paste placement and copy serialization take ProseMirror
// values, so all three are node-testable.
//
// Paste: text/plain that LOOKS like markdown with block structure (copied
// from a terminal, a .md file, a chat app) is parsed with the editor's own
// MarkdownManager instead of landing as literal `# Title` / `- item`
// paragraphs that then save escaped. The heuristic is deliberately
// conservative: prose with an incidental `- ` or `1. ` line stays a plain
// paste, and Mod-Shift-v always pastes literally.
//
// Copy: a selection holding block structure copies as markdown text, so the
// list markers and heading hashes survive into plain-text apps. A selection
// inside one textblock, or across plain paragraphs only, keeps the stock
// plain text: there is nothing to preserve, and the markdown escapes
// (`1\.`, `\*`) would only be noise.
import type { JSONContent } from "@tiptap/core";
import { type Fragment, type Node as PMNode, Slice } from "@tiptap/pm/model";
import { type EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { splitNote } from "./markdown-io";

const HEADING = /^ {0,3}#{1,6}[ \t]+\S/;
const BULLET = /^[ \t]*[-*+][ \t]+\S/;
const ORDERED = /^[ \t]*\d{1,9}[.)][ \t]+\S/;
const TASK = /^[ \t]*[-*+][ \t]+\[[ xX]\](?:[ \t]|$)/;
const FENCE = /^ {0,3}(?:`{3,}|~{3,})/;
const QUOTE = /^ {0,3}>/;
// A GFM delimiter row: pipes, dashes, colons, and at least one of each of
// `|` and `-`. It must follow a header row that has a pipe too.
const TABLE_DELIM = /^[ \t]*[|:-][ \t|:-]*$/;
// Unified diffs: `- removed` / `+ added` lines would otherwise read as a list.
const DIFF = /^(?:diff --git |@@ -\d|\+\+\+ [ab/]|--- [ab/]|index [0-9a-f]+\.\.)/;

/** Whether pasted plain text is markdown with block structure. Conservative:
 *  a false negative is a plain paste (today's behavior); a false positive
 *  reshapes someone's text. */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
  while (lines.length && lines[0].trim() === "") lines.shift();
  if (!lines.length) return false;
  if (lines[0].startsWith("#!")) return false; // a script
  if (lines.some((l) => DIFF.test(l))) return false;

  const nonEmpty = lines.filter((l) => l.trim() !== "");
  if (nonEmpty.length === 1) {
    // One line: a heading, a bullet, or a task. A lone `1. ` or `> ` line is
    // too often prose ("2024. A good year") or a shell prompt.
    const l = nonEmpty[0];
    return HEADING.test(l) || BULLET.test(l) || TASK.test(l);
  }

  if (lines.filter((l) => FENCE.test(l)).length >= 2) return true;
  if (lines.some((l) => TASK.test(l))) return true;
  for (let i = 0; i + 1 < lines.length; i++) {
    const delim = lines[i + 1];
    if (lines[i].includes("|") && TABLE_DELIM.test(delim) && /\|/.test(delim) && /-/.test(delim)) {
      return true;
    }
  }
  const listLines = lines.filter((l) => BULLET.test(l) || ORDERED.test(l)).length;
  const quoteLines = lines.filter((l) => QUOTE.test(l)).length;
  if (listLines >= 2 || quoteLines >= 2) return true;
  // A heading counts when it stands apart (a blank line or the end after it)
  // or sits with other structure. `# install\nnpm i` is a shell snippet.
  for (let i = 0; i < lines.length; i++) {
    if (!HEADING.test(lines[i])) continue;
    if (i + 1 === lines.length || lines[i + 1].trim() === "") return true;
    if (listLines + quoteLines >= 1) return true;
  }
  return false;
}

/** Pasted text minus a leading YAML block. A pasted note's frontmatter would
 *  otherwise parse as a rule plus a setext heading; a `---` fenced block with
 *  no `key:` line is kept, since that's ordinary markdown. */
export function pasteBody(text: string): string {
  const io = splitNote(text);
  if (io.frontmatter && !/^[\w-]+:/m.test(io.frontmatter)) return text.replace(/\r\n?/g, "\n");
  return io.body;
}

const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"]);

/** Insert parsed markdown blocks at the selection, as whole blocks: the
 *  caret's textblock splits around them, and an empty one is replaced.
 *  A pasted list landing in a list item of the same item type joins that
 *  list as sibling items instead of nesting a second list inside the item.
 *  The selection ends after the pasted content. */
export function markdownPasteTr(state: EditorState, content: Fragment): Transaction {
  const tr = state.tr;
  if (!state.selection.empty) tr.deleteSelection();
  const $pos = tr.selection.$from;
  const single = content.childCount === 1 ? content.firstChild : null;
  const itemDepth = $pos.depth - 1;
  const item = itemDepth > 0 ? $pos.node(itemDepth) : null;
  if (
    single &&
    LIST_TYPES.has(single.type.name) &&
    item &&
    $pos.parent.isTextblock &&
    single.firstChild?.type === item.type
  ) {
    const items = single.content;
    const before = $pos.before(itemDepth);
    const caretAfter = (end: number) =>
      tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1));
    if ($pos.parent.content.size === 0 && item.childCount === 1) {
      // an empty item: the pasted items take its place
      tr.replaceWith(before, $pos.after(itemDepth), items);
      caretAfter(before + items.size);
    } else if ($pos.parentOffset === 0 && $pos.index(itemDepth) === 0) {
      // the start of an item: the pasted items go in front of it
      tr.insert(before, items);
      caretAfter(before + items.size);
    } else {
      tr.replaceSelection(new Slice(items, 0, 0));
    }
  } else {
    tr.replaceSelection(new Slice(content, 0, 0));
  }
  return tr.scrollIntoView();
}

/** Is the slice a cut out of ONE textblock (a partial paragraph, heading,
 *  code block, or the text of one list item)? Wrappers are walked while the
 *  slice is open through them. */
export function isInlineSlice(slice: Slice): boolean {
  let frag = slice.content;
  for (let depth = 0; frag.childCount === 1; depth++) {
    const child = frag.firstChild as PMNode;
    if (child.isTextblock) return depth < slice.openStart && depth < slice.openEnd;
    if (depth >= slice.openStart || depth >= slice.openEnd) return false;
    frag = child.content;
  }
  return false;
}

/** The plain-text clipboard payload for a copied slice: markdown when it
 *  holds block structure, else null (the stock plain text). `serialize` is
 *  the editor's MarkdownManager.serialize over a doc JSON. */
export function markdownClipboardText(
  slice: Slice,
  serialize: (doc: JSONContent) => string,
): string | null {
  if (isInlineSlice(slice)) return null;
  let structured = false;
  slice.content.forEach((n) => {
    if (n.type.name !== "paragraph") structured = true;
  });
  if (!structured) return null;
  // Table rows from a cell selection, say, aren't a document.
  const top = slice.content.firstChild?.type.schema.topNodeType;
  if (!top?.validContent(slice.content)) return null;
  try {
    const text = serialize({
      type: "doc",
      content: (slice.content.toJSON() as JSONContent[] | null) ?? [],
    });
    return text.replace(/\n+$/, "") || null;
  } catch {
    return null; // a partial table or other shape the serializer can't take
  }
}

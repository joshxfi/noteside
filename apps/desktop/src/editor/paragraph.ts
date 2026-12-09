// paragraph.ts — the stock paragraph, with one fidelity fix: text that STARTS
// like a block marker is escaped on save, so it reopens as the same paragraph.
//
// @tiptap/markdown escapes text per text node, and only the inline delimiters
// (`\ ` * _ [ ] ~`); `<`, `>` and `&` become entities. Block markers depend on
// where a LINE starts, which no text node knows: a paragraph reading `# x`,
// `- x`, `1. x` or `---` was written verbatim and reopened as a heading, a
// list or a rule, and a file's own `\# x` escape was dropped on the first
// save. The paragraph's rendered string is where every line start is visible —
// its first line, each line after a hard break (`  \n`) and each soft newline
// inside a text node — so the escape runs there.
//
// A line that starts with 4+ spaces or a tab would reopen as an indented code
// block; its first whitespace character is written as `&#32;`/`&#9;` instead.
// @tiptap/markdown 3.35+ decodes numeric character references the way
// CommonMark does, so the entity reads back as the same character with no
// parse-side help. A literal `&` in text is saved as `&amp;`, so typed
// `&#32;` text survives too.
import { Paragraph } from "@tiptap/extension-paragraph";
import { ORDERED_LIST_MARKER_PATTERN } from "@tiptap/extension-list";

// `#` heading: 1–6 hashes, then a space/tab or the end of the line.
const ATX = /^( {0,3})(#{1,6})(?=[ \t]|$)/;
// `-`/`+` bullet (and a lone `-`, which is also a setext underline).
const BULLET = /^( {0,3})([-+])(?=[ \t]|$)/;
// Ordered markers Noteside's list tokenizer accepts: digits, roman numerals,
// one or two letters, then `.`/`)` and whitespace (extension-list's
// ORDERED_LIST_ITEM_REGEX; tokenizer-bounds.ts mirrors it). A digit marker also
// opens a list at the end of a line (CommonMark's empty item).
const ORDERED = new RegExp(`^(\\s*(?:${ORDERED_LIST_MARKER_PATTERN}))([.)])(?=\\s)`);
const ORDERED_EMPTY = /^( {0,3}\d{1,9})([.)])$/;
// A thematic break (`---`, `* * *`, `___`) or a setext underline (`===`, `=`).
const RULE = /^ {0,3}([-_*=])(?: *\1){2,} *$|^ {0,3}=+ *$/;
// A GFM table delimiter row (`--- | ---`, `:-: |`): only after the first line,
// where it would turn the line above into a table header.
const DELIM = /^ {0,3}\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/;
// Four spaces or a tab: an indented code block.
const INDENT = /^(?: {4}| {0,3}\t)/;

function escapeLine(line: string, first: boolean): string {
  if (INDENT.test(line)) {
    // An entity is not whitespace to the block parser, so the line stays a
    // paragraph; the inline parser decodes it back to the same character.
    const ws = line.search(/[ \t]/);
    return `${line.slice(0, ws)}${line[ws] === "\t" ? "&#9;" : "&#32;"}${line.slice(ws + 1)}`;
  }
  const lead = (line.match(/^ */)?.[0] ?? "").length;
  const bs = () => `${line.slice(0, lead)}\\${line.slice(lead)}`;
  if (ATX.test(line)) return bs();
  if (RULE.test(line)) return bs();
  if (BULLET.test(line)) return bs();
  if (!first && /[|:]/.test(line) && DELIM.test(line)) return bs();
  const ordered = ORDERED.exec(line) ?? ORDERED_EMPTY.exec(line);
  if (ordered) return `${ordered[1]}\\${line.slice(ordered[1].length)}`;
  return line;
}

/** Escape the start of every line in a paragraph's rendered markdown that
 *  would otherwise open a block (heading, list, rule, setext underline, table
 *  delimiter, indented code). Everything else — line ends included, which
 *  carry a hard break's two spaces — is untouched. */
export function escapeBlockStarts(rendered: string): string {
  if (!rendered) return rendered;
  return rendered
    .split("\n")
    .map((line, i) => escapeLine(line, i === 0))
    .join("\n");
}

const stockRender = Paragraph.config.renderMarkdown!;

export const NsParagraph = Paragraph.extend({
  renderMarkdown(node, h, ctx) {
    return escapeBlockStarts(stockRender.call(this, node, h, ctx));
  },
});

// block-types.ts — the block types a user can pick by name: the `/` menu's
// rows (slash-menu.ts) and the "Turn into" picker's rows (turn-into-picker.ts)
// both read THIS list, so a title or keyword can't drift between the two.
// Data only: no DOM, no editor imports, so node tests read it directly.
import { subseq } from "../components/list-nav";
import type { TurnTarget } from "./turn-into";

export interface BlockType {
  /** Stable key; slash-menu.ts maps it to the insert action. */
  id: string;
  title: string;
  /** The markdown it saves as, shown at the row's right edge. */
  hint: string;
  /** Other words a user may type for this block ("todo", "hr", "latex").
   *  Matched by prefix, one word at a time, so they don't widen the title's
   *  subsequence match into noise. */
  keywords: string[];
  /** What "Turn into" converts a block to. Absent for blocks that hold no
   *  text to convert (a table, math, a divider). */
  turnInto?: TurnTarget;
}

const CALLOUT_KEYWORDS = ["callout", "alert", "admonition"];
const MATH_KEYWORDS = ["latex", "equation", "formula", "tex", "katex"];

export const BLOCK_TYPES: BlockType[] = [
  { id: "text", title: "Text", hint: "", keywords: ["paragraph", "plain"], turnInto: "paragraph" },
  { id: "h1", title: "Heading 1", hint: "#", keywords: ["h1", "title"], turnInto: "heading1" },
  { id: "h2", title: "Heading 2", hint: "##", keywords: ["h2", "subtitle"], turnInto: "heading2" },
  { id: "h3", title: "Heading 3", hint: "###", keywords: ["h3"], turnInto: "heading3" },
  {
    id: "bulletList",
    title: "Bullet list",
    hint: "-",
    keywords: ["ul", "unordered", "bullets"],
    turnInto: "bulletList",
  },
  {
    id: "orderedList",
    title: "Numbered list",
    hint: "1.",
    keywords: ["ol", "ordered"],
    turnInto: "orderedList",
  },
  {
    id: "taskList",
    title: "Task list",
    hint: "- [ ]",
    keywords: ["todo", "checkbox", "checklist"],
    turnInto: "taskList",
  },
  { id: "table", title: "Table", hint: "3×3", keywords: ["grid"] },
  {
    id: "codeBlock",
    title: "Code block",
    hint: "```",
    keywords: ["pre", "fence", "snippet"],
    turnInto: "codeBlock",
  },
  {
    id: "quote",
    title: "Quote",
    hint: ">",
    keywords: ["blockquote", "citation"],
    turnInto: "blockquote",
  },
  {
    id: "callout-note",
    title: "Note callout",
    hint: "> [!NOTE]",
    keywords: [...CALLOUT_KEYWORDS, "info"],
    turnInto: "callout-note",
  },
  {
    id: "callout-tip",
    title: "Tip callout",
    hint: "> [!TIP]",
    keywords: [...CALLOUT_KEYWORDS, "hint"],
    turnInto: "callout-tip",
  },
  {
    id: "callout-important",
    title: "Important callout",
    hint: "> [!IMPORTANT]",
    keywords: CALLOUT_KEYWORDS,
    turnInto: "callout-important",
  },
  {
    id: "callout-warning",
    title: "Warning callout",
    hint: "> [!WARNING]",
    keywords: [...CALLOUT_KEYWORDS, "warn"],
    turnInto: "callout-warning",
  },
  {
    id: "callout-caution",
    title: "Caution callout",
    hint: "> [!CAUTION]",
    keywords: [...CALLOUT_KEYWORDS, "danger"],
    turnInto: "callout-caution",
  },
  { id: "mathBlock", title: "Math block", hint: "$$", keywords: MATH_KEYWORDS },
  { id: "inlineMath", title: "Inline math", hint: "$x$", keywords: MATH_KEYWORDS },
  {
    id: "divider",
    title: "Divider",
    hint: "---",
    keywords: ["hr", "rule", "line", "separator", "horizontal"],
  },
];

/** A fuzzy title match, or a keyword that starts with the (lowercase) query. */
export function matchesBlockType(query: string, type: BlockType): boolean {
  const q = query.toLowerCase();
  return subseq(q, type.title) || type.keywords.some((k) => k.startsWith(q));
}

/** The "Turn into" rows, in menu order. */
export const TURN_INTO_TYPES = BLOCK_TYPES.filter(
  (t): t is BlockType & { turnInto: TurnTarget } => t.turnInto !== undefined,
);

/** The title of a turn-into target ("Heading 1"). */
export function turnTargetTitle(target: TurnTarget): string {
  return TURN_INTO_TYPES.find((t) => t.turnInto === target)?.title ?? target;
}

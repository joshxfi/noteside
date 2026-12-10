// math.ts — inline math that follows the Pandoc rule for `$`, so prices are
// text. The stock tokenizer took any `$…$`: `costs $5 and $10` opened with
// `5 and ` as math, and its `trim()` lost the spaces on the next save
// (`$5 and$10`). Pandoc (and Obsidian) read `$latex$` only when the opening
// `$` has a non-space to its right, the closing `$` has a non-space to its
// left and is not followed by a digit, and the latex holds no `$`. The stock
// rule's "closing `$` not followed by another `$`" is kept, so `$$` stays
// display-math syntax.
//
// matchInlineMath is the ONE definition of that rule: the tokenizer below
// reads with it, and markdown-escapes.ts escapes exactly the `$` pairs it
// would read, so the parse and serialize sides cannot drift.
import { BlockMath, InlineMath } from "@tiptap/extension-mathematics";

const isSpace = (c: string | undefined) => c !== undefined && /\s/.test(c);

/** The inline math at the START of `src`, by the Pandoc rule, or undefined. */
export function matchInlineMath(src: string): { raw: string; latex: string } | undefined {
  if (src[0] !== "$") return undefined;
  const first = src[1];
  if (first === undefined || first === "$" || isSpace(first)) return undefined;
  const close = src.indexOf("$", 1);
  if (close < 0 || isSpace(src[close - 1])) return undefined;
  const after = src[close + 1];
  if (after === "$" || (after !== undefined && /\d/.test(after))) return undefined;
  return { raw: src.slice(0, close + 1), latex: src.slice(1, close) };
}

const stockInlineRender = InlineMath.config.renderMarkdown!;

export const NsInlineMath = InlineMath.extend({
  // Written trimmed: by the Pandoc rule `$ x$` is not math, so latex edited
  // to start or end with a space would otherwise reopen as text. (Trimming
  // once lost spaces only because the stock tokenizer swallowed prices.)
  renderMarkdown(node, h, ctx) {
    const latex = ((node.attrs?.latex as string | undefined) ?? "").trim();
    if (!latex) return stockInlineRender.call(this, node, h, ctx);
    return `$${latex}$`;
  },
  markdownTokenizer: {
    name: "inlineMath",
    level: "inline",
    start: (src: string) => src.indexOf("$"),
    tokenize: (src: string) => {
      const m = matchInlineMath(src);
      // No trim: the renderer writes the latex back verbatim.
      return m ? { type: "inlineMath", raw: m.raw, latex: m.latex } : undefined;
    },
  },
});

/** What `Mathematics.configure({ katexOptions })` registers, with the Pandoc
 *  inline rule in place of the stock one (Mathematics adds only these two).
 *  Block math renders in KaTeX display mode, as `$$…$$` reads everywhere else.
 *  Editing the LaTeX is math-editor.ts (the editor-behavior layer). */
export function mathExtensions(katexOptions: { throwOnError: boolean }) {
  return [
    BlockMath.configure({ katexOptions: { ...katexOptions, displayMode: true } }),
    NsInlineMath.configure({ katexOptions }),
  ];
}

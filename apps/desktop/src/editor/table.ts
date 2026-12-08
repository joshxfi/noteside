// table.ts — GFM pipe tables. TableKit's pieces, with one fidelity fix: the
// stock serializer never escapes literal `|` inside cell text, so a cell
// containing a pipe corrupts on the next parse (the cell splits). The escape
// wrapper below applies GFM's `\|` rule to every serialized cell — matching
// the parse-side preprocessor the extension already ships (which expects `\|`
// even inside code spans, per the GFM spec's odd-but-true table rule).
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
  renderTableToMarkdown,
} from "@tiptap/extension-table";
import type { MarkdownRendererHelpers } from "@tiptap/core";
import { boundTable } from "./tokenizer-bounds";

// GFM decides whether a `|` splits a cell by the backslashes right before it:
// an ODD count escapes it (cell text), an EVEN count — zero included — makes
// it a cell boundary. Text reaches here with every `\` already doubled by the
// text escape; code and math content arrive raw. So add one backslash exactly
// when the count is even:
//   text `pi|pe`  → `pi|pe`    (0) → `pi\|pe`
//   text `a\|b`   → `a\\|b`    (2) → `a\\\|b` → GFM keeps the pipe and
//                    unescapes to `a\\|b`; the inline parse reads `\\` as `\`
//                    → text `a\|b`
//   code `a|b`    → `` `a|b` `` (0) → `` `a\|b` `` → GFM → code `a|b`
//   code `a\|b`   → `` `a\|b` `` (1, odd) → unchanged → no split (the
//                    backslash itself is lost: GFM removes it before the
//                    inline parse, and no spelling avoids that)
const escapeCellPipes = (s: string): string =>
  s.replace(/(\\*)\|/g, (m: string, bs: string) => (bs.length % 2 === 0 ? `${bs}\\|` : m));

const NsTable = Table.extend({
  // Linear-time wrapper over the stock tokenizer (tokenizer-bounds.ts).
  markdownTokenizer: boundTable(Table.config.markdownTokenizer!),
  renderMarkdown(node, h) {
    const escaped: MarkdownRendererHelpers = {
      ...h,
      renderChildren: (nodes, separator) => escapeCellPipes(h.renderChildren(nodes, separator)),
    };
    return renderTableToMarkdown(node, escaped);
  },
});

export function tableExtensions() {
  return [NsTable, TableRow, TableHeader, TableCell];
}

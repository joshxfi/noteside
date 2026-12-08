// markdown-escapes.ts — text escapes @tiptap/markdown doesn't make.
//
// @tiptap/markdown escapes each text node with MarkdownManager's
// `escapeMarkdownSyntax` (only `\ ` * _ [ ] ~`), and offers no hook to extend
// it. So the method is wrapped ONCE on the prototype: every manager — the
// editor's, and the bare ones round-trip.test.ts builds — escapes the same
// way. Code text never reaches it (encodeTextForMarkdown skips code marks and
// code blocks before calling it).
import { MarkdownManager } from "@tiptap/markdown";
import { matchInlineMath } from "./math";

/** Escape both dollars of every pair the inline-math rule (math.ts) would
 *  read as math; leave every other `$` alone, so prices stay unescaped.
 *  Escaping both keeps the source symmetric: `\$x\$` reads as text `$x$` and
 *  is written back as `\$x\$`.
 *
 *  - `"Lunch $12, dinner $30"` → unchanged (the second `$` follows a space,
 *    so it can't close)
 *  - `"a$b$c"` → `"a\$b\$c"`
 *  - `"$x$"` → `"\$x\$"`
 *  - `"$5 and $10"` → unchanged
 *
 *  Runs on the stock escape's OUTPUT, where every `$` is live: the stock
 *  escape never writes `\$`, and it doubles any literal backslash. */
export function escapeDollars(text: string): string {
  if (!text.includes("$")) return text;
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const m = ch === "$" ? matchInlineMath(text.slice(i)) : undefined;
    if (m) {
      out += `\\$${m.latex}\\$`;
      i += m.raw.length;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

// The method is `private` in the published types; it is a plain prototype
// method at runtime.
type EscapeProto = { escapeMarkdownSyntax(text: string): string };
let installed = false;

/** Wrap `escapeMarkdownSyntax` once (idempotent). */
export function installMarkdownEscapes(): void {
  if (installed) return;
  const proto = MarkdownManager.prototype as unknown as EscapeProto;
  const stock = proto.escapeMarkdownSyntax;
  if (typeof stock !== "function") {
    throw new Error("MarkdownManager.prototype.escapeMarkdownSyntax is missing");
  }
  proto.escapeMarkdownSyntax = function (text: string) {
    return escapeDollars(stock.call(this, text));
  };
  installed = true;
}

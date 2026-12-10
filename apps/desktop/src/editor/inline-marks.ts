// inline-marks.ts — the stock code and link marks, with save fidelity fixes.
//
// Code: the stock mark always wrote single backticks, so a span holding a
// backtick (`` `x` ``) lost its fence on save, and it sorted BEFORE italic and
// strike, so `*`x`*` was rewritten `` `*x*` `` (italic inside the code text).
// A lower priority makes code the innermost mark; the fence is one backtick
// longer than the longest run inside, padded with a space when the text starts
// or ends with a backtick (CommonMark code-span rules).
//
// Link: the stock mark wrote the href raw, so `[doc](<my file.md>)` came back
// as `[doc](my file.md)` — not a link at all on reopen.
import type { JSONContent } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { Link } from "@tiptap/extension-link";
import { MarkdownManager } from "@tiptap/markdown";

// Serialize-only attrs stamped on a code mark by the pre-pass below. They are
// not schema attributes: they exist only on the JSON handed to the serializer.
const FENCE = "nsFence";
const PAD = "nsPad";

const longestBacktickRun = (s: string): number => {
  let longest = 0;
  for (const m of s.matchAll(/`+/g)) longest = Math.max(longest, m[0].length);
  return longest;
};

export const NsCode = Code.extend({
  // Below the default 100 of bold/italic/strike (link is 1000): the
  // serializer opens marks in extension order, so code opens last — innermost.
  priority: 90,
  // Inline code is never prose, whatever the spellcheck setting.
  addOptions() {
    return { ...this.parent!(), HTMLAttributes: { spellcheck: "false" } };
  },
  renderMarkdown(node, h) {
    if (!node.content) return "";
    const fence = (node.attrs?.[FENCE] as string | undefined) ?? "`";
    const pad = node.attrs?.[PAD] ? " " : "";
    return `${fence}${pad}${h.renderChildren(node.content)}${pad}${fence}`;
  },
});

const hasCode = (n: JSONContent) => n.marks?.some((m) => m.type === "code") ?? false;

/** Stamp each contiguous code span's fence onto its code marks. A mark's
 *  renderMarkdown only ever sees a placeholder (@tiptap/markdown renders a
 *  mark's opening and closing from a synthetic node), but it does see the
 *  mark's attrs — so the fence the span's TEXT needs travels there. Every
 *  node of one span gets identical attrs, so the serializer keeps the span
 *  open across them. A span without backticks is left untouched: its output
 *  is byte-identical to the stock mark's. Never mutates the input. */
export function stampCodeFences(nodes: JSONContent[]): JSONContent[] {
  let out: JSONContent[] | null = null;
  let i = 0;
  while (i < nodes.length) {
    if (!hasCode(nodes[i])) {
      i++;
      continue;
    }
    let j = i;
    let text = "";
    while (j < nodes.length && hasCode(nodes[j])) text += nodes[j++].text ?? "";
    const longest = longestBacktickRun(text);
    if (longest > 0) {
      const attrs = {
        [FENCE]: "`".repeat(longest + 1),
        [PAD]: text.startsWith("`") || text.endsWith("`"),
      };
      out ??= nodes.slice();
      for (let k = i; k < j; k++) {
        const n = nodes[k];
        out[k] = {
          ...n,
          marks: n.marks!.map((m) =>
            m.type === "code" ? { ...m, attrs: { ...m.attrs, ...attrs } } : m,
          ),
        };
      }
    }
    i = j;
  }
  return out ?? nodes;
}

// `renderNodesWithMarkBoundaries` is `private` in the published types; it is
// the one place inline content (paragraphs, headings, cells) is serialized.
type RenderProto = {
  renderNodesWithMarkBoundaries(nodes: JSONContent[], ...rest: unknown[]): string;
};
let installed = false;

/** Wrap the inline serializer once (idempotent) so code spans get their
 *  fences. Global like markdown-escapes.ts: bare test managers match the app. */
export function installCodeFences(): void {
  if (installed) return;
  const proto = MarkdownManager.prototype as unknown as RenderProto;
  const stock = proto.renderNodesWithMarkBoundaries;
  if (typeof stock !== "function") {
    throw new Error("MarkdownManager.prototype.renderNodesWithMarkBoundaries is missing");
  }
  proto.renderNodesWithMarkBoundaries = function (nodes, ...rest) {
    return stock.call(this, Array.isArray(nodes) ? stampCodeFences(nodes) : nodes, ...rest);
  };
  installed = true;
}

/** A link destination the parser reads back as the same href: the bare href
 *  when CommonMark allows it, else the `<…>` form — needed for a space or tab,
 *  a leading `<`, or parentheses that don't balance (a `)` with no open `(`
 *  before it counts). A newline fits neither form, so it is percent-encoded first. */
export function linkDestination(rawHref: string): string {
  const href = rawHref.replace(/\n/g, "%0A");
  let depth = 0;
  let unbalanced = false;
  for (const c of href) {
    if (c === "(") depth++;
    else if (c === ")" && --depth < 0) {
      unbalanced = true;
      break;
    }
  }
  if (depth !== 0) unbalanced = true;
  // A bare destination may not open with `<`: it would read as the `<…>` form.
  if (!unbalanced && !/[ \t]/.test(href) && !href.startsWith("<")) return href;
  return `<${href.replace(/[<>\\]/g, "\\$&")}>`;
}

const stockLinkParse = Link.config.parseMarkdown!;

export const NsLink = Link.extend({
  // A link whose ONLY child is an image is a linked image: the image node
  // carries the target in `href` (image.ts), since a mark can't wrap a block
  // image. Any other link parses as stock. (A link title on a linked image
  // is not kept.)
  parseMarkdown(token, helpers) {
    const kids = token.tokens ?? [];
    if (kids.length === 1 && kids[0].type === "image" && token.href) {
      const [img] = helpers.parseChildren([kids[0]]);
      if (img?.type === "image") return { ...img, attrs: { ...img.attrs, href: token.href } };
    }
    return stockLinkParse.call(this, token, helpers);
  },
  renderMarkdown(node, h) {
    const href = (node.attrs?.href as string | null | undefined) ?? "";
    const title = (node.attrs?.title as string | null | undefined) ?? "";
    const text = h.renderChildren(node);
    const dest = linkDestination(href);
    // A typed `[t](url 'say "hi"')` gives a title holding `"`; escape it (and
    // the backslash) so the double-quoted form reads back the same title.
    const quoted = title.replace(/["\\]/g, "\\$&");
    return title ? `[${text}](${dest} "${quoted}")` : `[${text}](${dest})`;
  },
});

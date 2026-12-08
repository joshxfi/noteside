// code-fence.ts — a code block's markdown, fenced by its content.
//
// The stock renderer always wrote ``` fences. Code that itself holds a ```
// line (a README pasted into a note) closed the fence early: the rest of the
// code reopened as prose, and for a file fenced with ~~~ or ```` the inner
// fence lines disappeared. A fence one backtick longer than the longest run
// anywhere in the code can't be closed by any line inside it.
import type { JSONContent, MarkdownRendererHelpers } from "@tiptap/core";

const longestBacktickRun = (s: string): number => {
  let longest = 0;
  for (const m of s.matchAll(/`+/g)) longest = Math.max(longest, m[0].length);
  return longest;
};

/** The stock code-block output, with a fence of max(3, longest run + 1)
 *  backticks — byte-identical to stock for code without a ``` run. */
export function renderFencedCode(node: JSONContent, h: MarkdownRendererHelpers): string {
  const language = (node.attrs?.language as string | null | undefined) || "";
  if (!node.content) return `\`\`\`${language}\n\n\`\`\``;
  const code = h.renderChildren(node.content);
  const fence = "`".repeat(Math.max(3, longestBacktickRun(code) + 1));
  return [`${fence}${language}`, code, fence].join("\n");
}

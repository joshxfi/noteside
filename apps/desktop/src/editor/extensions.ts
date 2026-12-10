// extensions.ts — the block editor's extension list, one builder so editor.tsx
// stays wiring-only. Everything here is MIT @tiptap/* or prosemirror-*.
//
// Serialization style is pinned HERE and only here: 2-space indentation,
// independent of cfg.tabWidth — the on-disk shape of a note must never churn
// because a settings stepper moved (tabWidth is a code-block Tab convenience,
// not a file format).
import { Extension, type JSONContent } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Markdown } from "@tiptap/markdown";
import { Marked, type marked } from "marked";
import { Heading } from "@tiptap/extension-heading";
import { ListItem, OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import { mathExtensions } from "./math";
import { MathEditing } from "./math-editor";
import { Chords, type ChordsOptions } from "./chords";
import { HtmlBlock } from "./html-passthrough";
import { FootnoteDefinition, FootnoteRef, RefDefinition } from "./source-blocks";
import { tableExtensions } from "./table";
import { boundOrderedList, boundTaskList, orderedListFallback } from "./tokenizer-bounds";
import { Callout } from "./callout";
import { NsImage } from "./image";
import { NsCodeBlock } from "./code-block";
import { renderFencedCode } from "./code-fence";
import { NsParagraph } from "./paragraph";
import { ActiveBlock } from "./active-block";
import { Placeholder } from "./placeholder";
import { Find } from "./find";
import { HoverHandle } from "./hover-handle";
import { LinkClick } from "./link-click";
import { MarkdownClipboard } from "./clipboard";
import { FormatKeyShield } from "./format";
import { SlashMenu } from "./slash-menu";
import { TableToolbar } from "./table-toolbar";
import { SelectionToolbar } from "./selection-toolbar";
import { Vim, type VimOptions } from "./vim";
import { installMarkdownEscapes } from "./markdown-escapes";
import { NsCode, NsLink, installCodeFences } from "./inline-marks";

// Serializer fixes @tiptap/markdown has no hook for: a `$` pair that would
// reopen as math, and a code span's fence sized to its text. Global prototype
// wraps, so bare test managers serialize like the app's; see
// markdown-escapes.ts and inline-marks.ts.
installMarkdownEscapes();
installCodeFences();

export interface ExtensionOpts {
  chords: ChordsOptions;
  /** Read live (ref) so a settings change needs no editor reconfigure. */
  getTabWidth: () => number;
  /** Display-URL resolver for images (Tauri asset protocol / passthrough). */
  resolveImageSrc?: (src: string) => string;
  /** Mod-click / follow target — opens in the system browser. */
  onOpenUrl?: (url: string) => void;
  /** May the `/` menu open right now? (vim: insert mode only.) */
  allowSlashMenu?: () => boolean;
  /** May the selection toolbar show right now? (vim: insert mode only.) */
  allowSelectionToolbar?: () => boolean;
  /** Editor messages from the block menu and the turn-into picker. */
  notify?: (msg: string) => void;
  /** The vim layer's options — present only when cfg.vimMode is on (the
   *  parent remounts on a vim-mode change via the editorKey suffix). */
  vim?: VimOptions | null;
}

/** A fresh marked instance (the `marked` option's type is the global's). A
 *  MarkdownManager built directly — tests, benches — must pass one too, or it
 *  shares the global parser with every other manager in the process. It also
 *  carries the blockquote-continuation list fix (tokenizer-bounds.ts). */
export function privateMarked(): typeof marked {
  const instance = new Marked(orderedListFallback(BoundOrderedList.config.markdownTokenizer!));
  return instance as unknown as typeof marked;
}

// The stock list tokenizers re-split the whole remaining document at every
// block boundary (quadratic opens); see tokenizer-bounds.ts.
/** Give every content-less list item an empty paragraph, recursively. A bare
 *  `1.` line parses to `{ type: "listItem", content: [] }`, which the schema
 *  (`listItem: paragraph block*`) rejects, so the item was dropped and the
 *  list renumbered on save (`Steps:\n\n1.\n2. b` came back starting at 2). */
function fillEmptyItems(node: JSONContent): JSONContent {
  const content = node.content?.map(fillEmptyItems);
  if (node.type === "listItem" && !content?.length) {
    return { ...node, content: [{ type: "paragraph" }] };
  }
  return content ? { ...node, content } : node;
}

const stockOrderedParse = OrderedList.config.parseMarkdown!;
const BoundOrderedList = OrderedList.extend({
  markdownTokenizer: boundOrderedList(OrderedList.config.markdownTokenizer!),
  parseMarkdown(token, helpers) {
    const out = stockOrderedParse.call(this, token, helpers);
    if (Array.isArray(out)) return out.map(fillEmptyItems);
    return out && !("mark" in out) ? fillEmptyItems(out) : out;
  },
});
/** An empty item saves as a bare marker (`-`, `1.`). The stock renderer wrote
 *  `- `, and marked reads a list whose first line is `- ` as the text "- ",
 *  so a list holding one empty bullet reopened as a paragraph (and saved next
 *  time as `\- `). A bare marker parses as an empty item everywhere. */
const EMPTY_ITEM_LINE = /^((?:[-*+]|[0-9]+[.)]))[ \t]+(?=\n|$)/;
const stockListItemRender = ListItem.config.renderMarkdown!;
const NsListItem = ListItem.extend({
  renderMarkdown(node, h, ctx) {
    const out = stockListItemRender.call(this, node, h, ctx);
    return typeof out === "string" ? out.replace(EMPTY_ITEM_LINE, "$1") : out;
  },
});

/** A heading is one line in markdown, so a hard break inside one saves as a
 *  space. The stock renderer wrote the break (`# a  \nb`), which reopened as a
 *  heading and a separate paragraph. */
const stockHeadingRender = Heading.config.renderMarkdown!;
const NsHeading = Heading.extend({
  renderMarkdown(node, h, ctx) {
    const out = stockHeadingRender.call(this, node, h, ctx);
    return typeof out === "string" ? out.replace(/[ \t]*\\?\n[ \t]*/g, " ") : out;
  },
});

const BoundTaskList = TaskList.extend({
  markdownTokenizer: boundTaskList(TaskList.config.markdownTokenizer!),
});
const FencedCodeBlock = CodeBlock.extend({ renderMarkdown: renderFencedCode });

/** The schema-bearing extension set — the exact configuration the round-trip
 *  tests exercise (round-trip.test.ts builds its MarkdownManager from THIS, so
 *  a config drift between app and test is impossible). Editor-behavior
 *  extensions (chords, Tab, lowlight code blocks — DOM-bound) stack on top in
 *  buildExtensions.
 *
 *  codeBlock comes from StarterKit here (schema + markdown fence spec); the
 *  app swaps it for the lowlight NodeView variant, which shares that spec. */
export function markdownExtensions(opts?: {
  codeBlock?: false;
  resolveImageSrc?: (src: string) => string;
  /** Undo grouping (not schema-bearing): vim mode stretches the typing-pause
   *  delay so an insert session undoes as ONE step — the vim layer seals
   *  groups itself around every normal-mode command. */
  undoRedo?: { newGroupDelay: number };
}) {
  return [
    StarterKit.configure({
      // Re-added below with save fidelity fixes (inline-marks.ts).
      code: false,
      link: false,
      // Re-added below with a content-sized fence (code-fence.ts), unless the
      // app brings its own (the lowlight NsCodeBlock, which shares it).
      codeBlock: false,
      ...(opts?.undoRedo ? { undoRedo: opts.undoRedo } : {}),
      // Re-added below with a linear-time tokenizer (tokenizer-bounds.ts).
      orderedList: false,
      // Re-added below with block-marker escapes on save (paragraph.ts).
      paragraph: false,
      // Re-added below: an empty item saves as a bare marker (NsListItem).
      listItem: false,
      // Re-added below: a hard break saves as a space (NsHeading).
      heading: false,
    }),
    NsParagraph,
    NsListItem,
    NsHeading,
    NsCode,
    NsLink.configure({
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      // Typing or pasting `[text](url)` becomes a link, the way it reads on
      // disk. Off (the stock default), the syntax stayed literal text and
      // saved escaped as `\[text\](url)`.
      markdownLinks: true,
    }),
    ...(opts?.codeBlock === false ? [] : [FencedCodeBlock]),
    BoundOrderedList,
    Markdown.configure({
      // A private parser per editor. Left unset, every MarkdownManager uses
      // marked's GLOBAL singleton and `use()`s its tokenizers into it — which
      // APPENDS: each note open stacked another copy of every custom tokenizer
      // onto the one parser, so parsing slowed with every note opened in the
      // session. markdownExtensions() runs once per editor mount.
      marked: privateMarked(),
      indentation: { style: "space", size: 2 },
      markedOptions: { gfm: true },
    }),
    ...tableExtensions(),
    BoundTaskList,
    TaskItem.configure({ nested: true }),
    ...mathExtensions({ throwOnError: false }),
    NsImage.configure({ resolveSrc: opts?.resolveImageSrc ?? ((src) => src) }),
    Callout,
    HtmlBlock,
    RefDefinition,
    FootnoteDefinition,
    FootnoteRef,
  ];
}

// Tab keeps focus inside the editor (the CM editor's focus-trap contract):
// in a TABLE it moves to the next cell — growing a fresh row when tabbed past
// the last one (the standard table UX; this MUST come before the fallbacks or
// they shadow it); in a list it nests/unnests the item; elsewhere it inserts
// tabWidth spaces at the caret (the issue-#23 behavior — never
// indent-the-whole-line).
function tabKey(getTabWidth: () => number) {
  return Extension.create({
    name: "nsTab",
    addKeyboardShortcuts() {
      return {
        Tab: () =>
          this.editor.commands.first(({ commands, can, chain }) => [
            () => commands.goToNextCell(),
            () => can().addRowAfter() && chain().addRowAfter().goToNextCell().run(),
            () => commands.sinkListItem("listItem"),
            // An item that can't nest (the first of its list) swallows Tab —
            // Notion's behavior; the space fallback below used to land two
            // spaces INSIDE the bullet text. A code block inside an item still
            // indents (falls through).
            () =>
              commands.command(({ state }) => {
                const $from = state.selection.$from;
                if ($from.parent.type.spec.code) return false;
                for (let d = $from.depth; d > 0; d--) {
                  const n = $from.node(d).type.name;
                  if (n === "listItem" || n === "taskItem") return true;
                }
                return false;
              }),
            // raw insertText — insertContent would route through the markdown
            // parser, which eats a whitespace-only string entirely
            () =>
              commands.command(({ tr, dispatch }) => {
                if (dispatch) tr.insertText(" ".repeat(getTabWidth()));
                return true;
              }),
          ]),
        "Shift-Tab": () =>
          this.editor.commands.first(({ commands }) => [
            () => commands.goToPreviousCell(),
            () => commands.liftListItem("listItem"),
            // Swallow even when there's nothing to dedent — Tab must not walk
            // focus out of the editor in either direction.
            () => true,
          ]),
      };
    },
  });
}

// Tiptap's extensionManager.nodeViews/markViews are GETTERS that mint fresh
// factory functions on every read. The view is created with one set, then
// @tiptap/react's EditorContent calls editor.createNodeViews(), which reads the
// getters again and setProps()es the new set — ProseMirror compares node views
// by function identity, so every mount redrew the WHOLE document a second time
// (~150ms on a 5,000-block note, measured). The getters' inputs (extensions,
// schema, storage) are fixed once the editor is constructed, so reading them
// once at beforeCreate — before the view exists — and pinning the result is
// output-identical, minus the redraw.
const StableViews = Extension.create({
  name: "nsStableViews",
  onBeforeCreate() {
    const manager = this.editor.extensionManager;
    Object.defineProperty(manager, "nodeViews", { value: manager.nodeViews });
    Object.defineProperty(manager, "markViews", { value: manager.markViews });
  },
});

/** Vim: an insert session is one undo step — typing pauses inside it don't
 *  split the group (the layer seals a group on Esc and around every
 *  normal-mode command); 30s is the safety valve for a walked-away session. */
const VIM_UNDO_GROUP_DELAY_MS = 30_000;

export function buildExtensions(opts: ExtensionOpts) {
  return [
    ...markdownExtensions({
      codeBlock: false,
      resolveImageSrc: opts.resolveImageSrc,
      ...(opts.vim ? { undoRedo: { newGroupDelay: VIM_UNDO_GROUP_DELAY_MS } } : {}),
    }),
    NsCodeBlock,
    MathEditing,
    StableViews,
    ActiveBlock,
    Placeholder,
    Find,
    SlashMenu.configure({ allow: opts.allowSlashMenu ?? (() => true) }),
    HoverHandle.configure({
      dispatch: opts.chords.dispatch,
      getOverrides: opts.chords.getOverrides,
      notify: opts.notify ?? (() => {}),
    }),
    TableToolbar.configure({ dispatch: opts.chords.dispatch }),
    SelectionToolbar.configure({
      dispatch: opts.chords.dispatch,
      getOverrides: opts.chords.getOverrides,
      allow: opts.allowSelectionToolbar ?? (() => true),
      notify: opts.notify ?? (() => {}),
    }),
    LinkClick.configure({ onOpenUrl: opts.onOpenUrl ?? (() => {}) }),
    MarkdownClipboard,
    Chords.configure(opts.chords),
    FormatKeyShield,
    tabKey(opts.getTabWidth),
    ...(opts.vim ? [Vim.configure(opts.vim)] : []),
  ];
}

// editor.tsx — the note editor: a Notion-like WYSIWYG block editor over
// markdown (Tiptap v3 / ProseMirror). Markdown files stay the source of truth:
// the doc is parsed from disk text at mount (frontmatter split off verbatim by
// markdown-io.ts) and serialized back through @tiptap/markdown on save.
//
// The seams the app relies on (see AGENTS.md):
// - onChange passes a THUNK capturing the immutable PM doc — serialization runs
//   when the session actually writes (autosave debounce / explicit save), never
//   on the typing path.
// - Dirtiness is doc.eq against the saved-doc snapshot: exact, synchronous, and
//   it RETRACTS on undo-to-saved (the CM editor needed a debounced string
//   compare for this).
// - The parent remounts via `key` (session editorKey + vim suffix); everything
//   else (chords, tabWidth) reconfigures live through refs.
// - Typing must never re-render React beyond this component's own status bar:
//   shouldRerenderOnTransaction is false and all node views are plain DOM.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import type { Editor as TiptapEditor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Selection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { convertFileSrc } from "@tauri-apps/api/core";
import "katex/dist/katex.min.css";
import { inUntouchedFrame, isTauri } from "../use-window-controls";
import type { AppCommand, ChordOverrides, Command } from "./commands";
import { buildExtensions } from "./extensions";
import { ExBar } from "./ex-bar";
import { FindBar } from "./find-bar";
import { clearFind, findNext, findPrev } from "./find";
import { VIM_ENTER_INSERT_META } from "./vim";
import { blockStart } from "./vim/motions";
import { syncDomSelection } from "./dom-selection";
import {
  deleteBlockTr,
  duplicateBlockTr,
  inHeaderRow,
  moveBlockTr,
  toggleTaskTr,
} from "./block-ops";
import { openTurnIntoPicker } from "./turn-into-picker";
import { focusSelectionToolbar } from "./selection-toolbar";
import { pickCodeLanguageAtCaret } from "./code-block";
import { editMathAtCaret } from "./math-editor";
import { LINK_EDITOR_SELECTOR, openLinkEditor } from "./link-editor";
import { isFormatAction, runFormat } from "./format";
import { posForBodyLine } from "./goto";
import { joinNote, type NoteIO, splitNote } from "./markdown-io";
import { docWordCount, transactionWordDelta } from "./pm-doc";
import { PlainEditor } from "./plain-editor";
import { type EditorStat, StatusBar } from "./status-bar";
import { urlAt } from "../links";

export interface EditorProps {
  /** Changing this remounts the editor (fresh doc) — parent keys on it. */
  notePath: string;
  fileLabel: string;
  initialText: string;
  savedText: string;
  /** Session-tracked dirty state (note buffers). Undefined = derive locally
   *  (the config buffer). */
  dirty?: boolean;
  vimMode: boolean;
  /** Indent width in spaces — what Tab inserts (code blocks, loose text). */
  tabWidth: number;
  /** The browser's spellcheck on the note text (default on, the contenteditable
   *  default). Code blocks and inline code opt out at their own DOM. */
  spellcheck?: boolean;
  /** Non-vim chord overrides (`bind` lines), read live by the chord layer. */
  chordOverrides?: ChordOverrides;
  /** Vim insert-escape sequence (e.g. "jk"); consumed by the vim layer. */
  escMap: string;
  /** 1-based source line to open on (e.g. a grep hit). */
  gotoLine?: number;
  /** A just-created note: the mount selects the title heading's text so the
   *  first keystrokes replace "Untitled" (vim mode starts in insert for it). */
  selectTitle?: boolean;
  /** The open notebook's root path — relative image srcs resolve against it. */
  notebookRoot?: string;
  refocusToken: number;
  onChange: (text: string | (() => string), dirty: boolean) => void;
  onSave: (text: string) => void;
  onQuit: () => void;
  onCommand: (c: AppCommand) => void;
  /** Open an external URL under the caret in the system browser. */
  onOpenUrl: (url: string) => void;
  /** Editor-originated messages (unknown ex command, blocked paste). */
  onNotify?: (msg: string) => void;
  /** Hands the app the editor's command dispatch so the searchable palette can
   *  run editor-action commands (table ops). Explicit prop wiring, NOT a
   *  module singleton (a shared-module registry splits into two instances the
   *  moment dev HMR timestamps one importer's URL). `alive: false` retires the
   *  SAME fn — identity matters because useEditor DEFERS destruction, so on a
   *  note switch the old editor's teardown lands AFTER the new one registered. */
  onRegisterDispatch?: (fn: (cmd: Command) => void, alive: boolean) => void;
}

const MODE_LABEL: Record<string, string> = {
  normal: "Normal",
  insert: "Insert",
  visual: "Visual",
};

/** Serialize a captured (immutable) PM doc back to full disk text. */
function serializeDoc(editor: TiptapEditor, io: NoteIO, doc: PMNode): string {
  const manager = editor.storage.markdown.manager;
  return joinNote(io, manager.serialize(doc.toJSON()));
}

/** Resolve an image src for DISPLAY (attrs keep the written value verbatim):
 *  absolute URLs pass through; relative paths resolve against the notebook
 *  root via the Tauri asset protocol. In the web/demo build a relative src
 *  stays relative and simply shows its alt text. */
function resolveImageSrc(src: string, notebookRoot: string | undefined): string {
  if (/^(https?:|data:|asset:)/i.test(src)) return src;
  if (!isTauri() || !notebookRoot) return src;
  const rel = src.replace(/^\.\//, "");
  return convertFileSrc(`${notebookRoot.replace(/\/$/, "")}/${rel}`);
}

/** The URL under the caret: a link mark's href, else links.ts urlAt over the
 *  caret's textblock (bare URLs usually autolink, so this is the fallback).
 *
 *  Also probes the position BEFORE the caret: urlAt's end is half-open, so a
 *  caret resting immediately after a URL (having just typed it, or arrowed to
 *  the line end) would otherwise find nothing — following there is exactly
 *  what a user means, and it's what vim's own caret-left convention implies. */
function urlAtCaret(editor: TiptapEditor): string | null {
  const $head = editor.state.selection.$head;
  const link = $head.marks().find((m) => m.type.name === "link");
  if (link?.attrs.href) return link.attrs.href as string;
  if (!$head.parent.isTextblock) return null;
  const text = $head.parent.textBetween(0, $head.parent.content.size, "\n", " ");
  const at = $head.parentOffset;
  return urlAt(text, at) ?? (at > 0 ? urlAt(text, at - 1) : null);
}

export function Editor(props: EditorProps) {
  if (props.notePath === "config") {
    return (
      <PlainEditor
        fileLabel={props.fileLabel}
        initialText={props.initialText}
        savedText={props.savedText}
        chordOverrides={props.chordOverrides}
        refocusToken={props.refocusToken}
        onChange={props.onChange}
        onSave={props.onSave}
        onQuit={props.onQuit}
        onCommand={props.onCommand}
      />
    );
  }
  return <RichEditor {...props} />;
}

function RichEditor(props: EditorProps) {
  // Latest-value mirrors for the editor's long-lived closures (extension
  // callbacks, onUpdate, the command dispatcher). Written from an effect, never
  // during render: a render React discards must not leak its props into a live
  // closure, and every reader runs at event time — after the commit.
  const propsRef = useRef(props);
  const savedRef = useRef(props.savedText);
  useEffect(() => {
    propsRef.current = props;
    savedRef.current = props.savedText;
  });

  // Mount-stable: the session remounts this component (editorKey) per open.
  const [io] = useState<NoteIO>(() => splitNote(props.initialText));

  const editorRef = useRef<TiptapEditor | null>(null);
  // Running word total, seeded at mount and advanced by per-step deltas.
  const wordsRef = useRef(0);
  // The doc as of the last landed save — the dirtiness baseline.
  const savedDocRef = useRef<PMNode | null>(null);
  // What the last-run serialize thunk produced, so the savedText effect below
  // can recognize "our save landed" and advance the baseline to that doc.
  const lastSerializedRef = useRef<{ text: string; doc: PMNode } | null>(null);

  // Mode is owned by the vim layer via onModeChange; non-vim is fixed "text".
  const [mode, setMode] = useState(props.vimMode ? "normal" : "text");
  // Event-time mirror of the vim mode for the extensions (the slash menu may
  // open in insert mode only); written from the vim layer's callback, which
  // fires BEFORE the mode-change transaction the suggestion plugin observes.
  const modeRef = useRef(props.vimMode ? "normal" : "text");
  // showcmd: the pending vim count/operator ("2d", "ci"); "" when idle.
  const [pending, setPending] = useState("");
  // The find bar: null when closed. `seq` bumps on every replace command, so
  // the bar can focus its replace input even when it is already open.
  const [findBar, setFindBar] = useState<{
    replace: boolean;
    seq: number;
    findSeq: number;
  } | null>(null);
  const [exOpen, setExOpen] = useState(false);
  const [stat, setStat] = useState<EditorStat>({
    words: 0,
    line: 1,
    col: 1,
    pct: "All",
    dirty: false,
  });

  const setCursorStat = (editor: TiptapEditor, dirty?: boolean) => {
    const state = editor.state;
    const $head = state.selection.$head;
    const blockIdx = $head.index(0);
    const blocks = state.doc.childCount;
    const next = {
      line: blockIdx + 1,
      col: ($head.parent.isTextblock ? $head.parentOffset : 0) + 1,
      pct: blocks <= 1 ? "All" : Math.round((blockIdx / (blocks - 1)) * 100) + "%",
    };
    setStat((s) => {
      const d = dirty === undefined ? s.dirty : dirty;
      const w = wordsRef.current;
      if (
        s.line === next.line &&
        s.col === next.col &&
        s.pct === next.pct &&
        s.dirty === d &&
        s.words === w
      ) {
        return s; // unchanged — skip the re-render
      }
      return { ...s, ...next, words: w, dirty: d };
    });
  };

  // Mount-stable like dispatchCommand below, which closes over both: `io` is
  // mount-once state and everything else is a ref.
  const serializeNow = useCallback(
    (editor: TiptapEditor): string => {
      const doc = editor.state.doc;
      const text = serializeDoc(editor, io, doc);
      lastSerializedRef.current = { text, doc };
      return text;
    },
    [io],
  );

  // Table ops arrive from the palette/ex bar/toolbar with the caret anywhere;
  // focus() first (the palette blurred the editor), honest flash otherwise.
  const runTableOp = useCallback((chained: { run: () => boolean }) => {
    if (!chained.run()) propsRef.current.onNotify?.("not in a table");
  }, []);

  // Block ops (block-ops.ts) build a transaction from state; null means the
  // caret isn't where the op applies. The DOM selection is synced after the
  // dispatch (the WebKit rule for programmatic selection on the keyboard path).
  const runBlockOp = useCallback((tr: Transaction | null, failMsg: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    if (!tr) {
      propsRef.current.onNotify?.(failMsg);
      return;
    }
    editor.view.dispatch(tr.scrollIntoView());
    // A node selection stays PM's to draw: a forced DOM range over the node
    // could read back as a text selection.
    if (editor.state.selection instanceof TextSelection) syncDomSelection(editor);
  }, []);

  // Run a table command in the editor's context: AppCommands go to onCommand,
  // editor actions act on the live editor. Powers the always-on Mod- chords.
  //
  // Mount-stable: onCreate registers this function with App and onDestroy
  // retires it BY IDENTITY (app.tsx onRegisterDispatch). @tiptap/react routes
  // both callbacks through the LATEST render's options, so a per-render arrow
  // registered render-1's closure and retired render-N's — the retire never
  // matched and App kept a dead editor's dispatcher. Everything it touches is
  // a ref or mount-stable, so this never rebuilds.
  const dispatchCommand = useCallback(
    (cmd: Command) => {
      const editor = editorRef.current;
      const p = propsRef.current;
      if (cmd.command) {
        p.onCommand(cmd.command);
        return;
      }
      if (!editor) return;
      if (cmd.editor === "save") p.onSave(serializeNow(editor));
      else if (cmd.editor === "quit") p.onQuit();
      else if (cmd.editor === "saveQuit") {
        p.onSave(serializeNow(editor));
        p.onQuit();
      } else if (cmd.editor === "follow") {
        const url = urlAtCaret(editor);
        if (url) p.onOpenUrl(url);
      } else if (cmd.editor === "search") {
        // Opens the bar, or refocuses it when it is already open, so the
        // palette's "Find in note" never closes it. The find chord pressed
        // inside the bar still closes it (find-bar.tsx), as Esc does.
        setFindBar((bar) => ({
          replace: bar?.replace ?? false,
          seq: bar?.seq ?? 0,
          findSeq: (bar?.findSeq ?? 0) + 1,
        }));
      } else if (cmd.editor === "replace") {
        setFindBar((bar) => ({
          replace: true,
          seq: (bar?.seq ?? 0) + 1,
          findSeq: bar?.findSeq ?? 0,
        }));
      } else if (cmd.editor === "searchNext") {
        findNext(editor);
      } else if (cmd.editor === "searchPrev") {
        findPrev(editor);
      } else if (cmd.editor === "moveBlockUp" || cmd.editor === "moveBlockDown") {
        const dir = cmd.editor === "moveBlockUp" ? -1 : 1;
        runBlockOp(moveBlockTr(editor.state, dir), "can't move further");
      } else if (cmd.editor === "toggleTask") {
        runBlockOp(toggleTaskTr(editor.state), "not in a task list");
      } else if (cmd.editor === "tableAddRow") {
        runTableOp(editor.chain().focus().addRowAfter());
      } else if (cmd.editor === "tableAddRowBefore") {
        // The first row is the header in GFM: a row above it would save as
        // the header and push the real one into the body.
        if (inHeaderRow(editor.state)) p.onNotify?.("can't add a row above the header row");
        else runTableOp(editor.chain().focus().addRowBefore());
      } else if (cmd.editor === "tableDelRow") {
        runTableOp(editor.chain().focus().deleteRow());
      } else if (cmd.editor === "tableAddCol") {
        runTableOp(editor.chain().focus().addColumnAfter());
      } else if (cmd.editor === "tableAddColBefore") {
        runTableOp(editor.chain().focus().addColumnBefore());
      } else if (cmd.editor === "tableDelCol") {
        runTableOp(editor.chain().focus().deleteColumn());
      } else if (cmd.editor === "tableDelete") {
        runTableOp(editor.chain().focus().deleteTable());
      } else if (cmd.editor === "editMath") {
        if (!editMathAtCaret(editor)) p.onNotify?.("no math at the caret");
      } else if (cmd.editor === "setCodeLanguage") {
        if (!pickCodeLanguageAtCaret(editor)) p.onNotify?.("not in a code block");
      } else if (cmd.editor === "editLink") {
        openLinkEditor(editor, (msg) => propsRef.current.onNotify?.(msg));
      } else if (cmd.editor === "turnInto") {
        openTurnIntoPicker(editor, { notify: (msg) => propsRef.current.onNotify?.(msg) });
      } else if (cmd.editor === "duplicateBlock") {
        runBlockOp(duplicateBlockTr(editor.state), "nothing to duplicate here");
      } else if (cmd.editor === "deleteBlock") {
        runBlockOp(deleteBlockTr(editor.state), "can't delete the header row");
      } else if (cmd.editor === "focusToolbar") {
        if (!focusSelectionToolbar(editor)) p.onNotify?.("select some text to format first");
      } else if (cmd.editor && isFormatAction(cmd.editor)) {
        if (!runFormat(editor, cmd.editor)) {
          p.onNotify?.(`can't apply ${cmd.title.toLowerCase()} here`);
        } else if (editor.state.selection instanceof TextSelection) {
          // a block toggle re-maps the selection from a keydown: the WebKit rule
          syncDomSelection(editor);
        }
      }
    },
    [setFindBar, runTableOp, runBlockOp, serializeNow],
  );

  // Built ONCE per mount. @tiptap/react compares `extensions` by element
  // identity on every render and calls editor.setOptions() (→ view.updateState
  // → every plugin view's update, incl. the table toolbar's rect reads) when it
  // differs — a per-render buildExtensions() failed that compare on every caret
  // move. Every callback reads live values through refs, and vimMode is part of
  // the remount key, so nothing here needs a rebuild.
  //
  // The callbacks below read the latest-props ref at EVENT time (keydown,
  // click, image resolve) — the extension factory only stores them. The
  // lint rule can't see past the render-time call and flags the reads.
  // oxlint-disable-next-line react/refs
  const [extensions] = useState(() =>
    buildExtensions({
      chords: {
        getOverrides: () => propsRef.current.chordOverrides,
        dispatch: dispatchCommand,
      },
      getTabWidth: () => propsRef.current.tabWidth,
      resolveImageSrc: (src) => resolveImageSrc(src, propsRef.current.notebookRoot),
      onOpenUrl: (url) => propsRef.current.onOpenUrl(url),
      allowSlashMenu: () => modeRef.current !== "normal" && modeRef.current !== "visual",
      allowSelectionToolbar: () => modeRef.current !== "normal" && modeRef.current !== "visual",
      notify: (msg) => propsRef.current.onNotify?.(msg),
      vim: props.vimMode
        ? {
            getEscMap: () => propsRef.current.escMap,
            getTabWidth: () => propsRef.current.tabWidth,
            onModeChange: (m) => {
              modeRef.current = m;
              setMode(m);
            },
            onPending: setPending,
            hooks: {
              palette: () => propsRef.current.onCommand("palette"),
              exBar: () => setExOpen(true),
              findBar: () => setFindBar((bar) => bar ?? { replace: false, seq: 0, findSeq: 0 }),
              follow: () => {
                const ed = editorRef.current;
                if (!ed) return;
                const url = urlAtCaret(ed);
                if (url) propsRef.current.onOpenUrl(url);
              },
              notify: (msg) => propsRef.current.onNotify?.(msg),
            },
          }
        : null,
    }),
  );

  // A new object only when spellcheck flips: useEditor compares options by
  // identity, and a changed editorProps is what sends the attribute to the live
  // view (setOptions → view.setProps), with no remount.
  const spellcheck = props.spellcheck ?? true;
  const editorProps = useMemo(
    () => ({ attributes: { spellcheck: spellcheck ? "true" : "false" } }),
    [spellcheck],
  );

  const editor = useEditor({
    extensions,
    editorProps,
    content: io.body,
    contentType: "markdown",
    // Focus is dispatched from onCreate below, NOT via the autofocus option:
    // Tiptap runs autofocus in a create-time setTimeout that can race a rapid
    // destroy/recreate (note switch) into "Applying a mismatched transaction".
    autofocus: false,
    // Create the editor in an effect, not during render: render-phase creation
    // fires onCreate's setState before mount (React 19 warns) and a discarded
    // concurrent render's instance then crashes the NEXT mount with
    // "Applying a mismatched transaction".
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    onCreate({ editor: ed }) {
      editorRef.current = ed;
      propsRef.current.onRegisterDispatch?.(dispatchCommand, true);
      const doc = ed.state.doc;
      wordsRef.current = docWordCount(doc);
      if (propsRef.current.initialText === savedRef.current) {
        savedDocRef.current = doc;
      } else {
        // Reopened dirty buffer: the baseline is the SAVED text's doc, parsed
        // once here so undo-to-saved can still retract dirtiness exactly.
        try {
          const savedIo = splitNote(savedRef.current);
          const manager = ed.storage.markdown.manager;
          savedDocRef.current = ed.schema.nodeFromJSON(manager.parse(savedIo.body));
        } catch {
          savedDocRef.current = null; // never clean until a save lands
        }
      }
      setStat({
        words: wordsRef.current,
        line: 1,
        col: 1,
        pct: "All",
        dirty: propsRef.current.initialText !== savedRef.current,
      });
      // Selection first, DOM focus second — never commands.focus() here: its
      // view.focus() runs MID-command, and WebKit fires selectionchange
      // synchronously, dispatching a repair transaction that stales the
      // command's own ("Applying a mismatched transaction").
      const goto = propsRef.current.gotoLine ?? 0;
      const bodyLine = goto - io.frontmatterLines;
      const gotoPos =
        goto > 0 && bodyLine >= 1 ? posForBodyLine(ed.state.doc, io.body, bodyLine) : null;
      const first = ed.state.doc.firstChild;
      const titleSel =
        gotoPos === null &&
        propsRef.current.selectTitle &&
        first?.type.name === "heading" &&
        first.content.size > 0
          ? TextSelection.create(ed.state.doc, 1, 1 + first.content.size)
          : null;
      const sel =
        titleSel ??
        (gotoPos !== null
          ? Selection.near(ed.state.doc.resolve(gotoPos))
          : Selection.atStart(ed.state.doc));
      const tr = ed.state.tr.setSelection(sel).scrollIntoView();
      // A ranged selection in vim normal mode reads as visual mode; a fresh
      // note's title is meant to be typed over, so the vim layer enters insert
      // with this same transaction.
      if (propsRef.current.vimMode && titleSel) {
        tr.setMeta(VIM_ENTER_INSERT_META, true);
      }
      ed.view.dispatch(tr);
      // The mount focus yields to an overlay that already owns focus: a pin,
      // rename, or delete remounts the editor asynchronously, and a palette or
      // finder the user opened in that window must keep its input (its close
      // hands focus back through refocusToken). Stealing it here left the
      // user typing a command into a note. A modal panel that holds focus
      // itself (Settings, opened before the editor mounted) counts too, and so
      // does the sidebar's note list while a keyboard user works in it
      // (`data-hold-focus`: Space opens a note without leaving the list).
      const active = document.activeElement;
      const overlayOwnsFocus =
        active instanceof HTMLElement &&
        !ed.view.dom.contains(active) &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.closest('[role="dialog"], [data-hold-focus]') !== null);
      // In the landing demo's iframe, focus would take the visitor's keys
      // away from the page, so the editor waits until the frame is clicked.
      if (!overlayOwnsFocus && !inUntouchedFrame()) ed.view.focus();
      setCursorStat(ed);
    },
    onUpdate({ editor: ed, transaction }) {
      if (!transaction.docChanged) return;
      wordsRef.current += transactionWordDelta(transaction);
      const doc = ed.state.doc;
      const saved = savedDocRef.current;
      const dirty = !saved || saved.nodeSize !== doc.nodeSize || !doc.eq(saved);
      const manager = ed.storage.markdown.manager;
      lastSerializedRef.current = null;
      propsRef.current.onChange(() => {
        const text = joinNote(io, manager.serialize(doc.toJSON()));
        lastSerializedRef.current = { text, doc };
        return text;
      }, dirty);
      setCursorStat(ed, dirty);
    },
    onSelectionUpdate({ editor: ed }) {
      setCursorStat(ed);
    },
    onDestroy() {
      propsRef.current.onRegisterDispatch?.(dispatchCommand, false);
      editorRef.current = null;
    },
  });
  // Destroy the editor as this component unmounts, BEFORE <EditorContent>'s
  // componentWillUnmount (React runs a deleted subtree's cleanups
  // parent-first). That hook calls view.setProps({ nodeViews: {} }) on a live
  // editor to detach React node views we don't use, which REDRAWS the whole
  // document and re-syncs the selection into it: ~2s in WebKit when leaving a
  // 5,000-block note, measured. On a destroyed editor it's skipped, and
  // useEditor's own deferred destroy finds it already destroyed.
  useLayoutEffect(
    () => () => {
      const ed = editorRef.current;
      if (ed && !ed.isDestroyed) ed.destroy();
    },
    [],
  );
  // useEditor builds the instance in its own effect (immediatelyRender: false)
  // and re-renders once it exists; mirror it for the event-time readers
  // (dispatch, vim hooks, the refocus effect below — declared after this).
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    // Plain DOM focus — the selection is wherever the user left it, and a
    // commands.focus() dispatch here has the same WebKit reentrancy trap as
    // the onCreate one above.
    //
    // The find bar keeps focus it already holds: run from the palette, it
    // mounts (and focuses its input) in the same commit as the palette's
    // close, and its effect runs before this one (child first). The math
    // editor, the language picker (popover.ts) and the link popover open the
    // same way.
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.closest(`.av-find, .av-pop, ${LINK_EDITOR_SELECTOR}`)
    ) {
      return;
    }
    editorRef.current?.view.focus();
  }, [props.refocusToken]);

  // A save landed (savedText caught up with what we serialized): advance the
  // dirtiness baseline to that doc.
  useEffect(() => {
    const last = lastSerializedRef.current;
    if (last && props.savedText === last.text) savedDocRef.current = last.doc;
  }, [props.savedText]);

  // Note buffers carry session-tracked dirtiness; it overrides the editor's
  // own doc.eq reading in the status bar (they agree in steady state — the
  // session's flag is what a landed save clears, with no transaction to
  // re-derive from). Derived, not synced through state, so a prop change
  // never costs a second render.
  const shownStat = useMemo(
    () =>
      props.dirty === undefined || props.dirty === stat.dirty
        ? stat
        : { ...stat, dirty: props.dirty },
    [stat, props.dirty],
  );

  return (
    <div className="av-editor" data-vim-mode={props.vimMode ? mode : undefined}>
      <div className="av-cm">
        {findBar && editor && (
          <FindBar
            editor={editor}
            skipCurrent={props.vimMode}
            replace={findBar.replace}
            replaceSeq={findBar.seq}
            findSeq={findBar.findSeq}
            chordOverrides={props.chordOverrides}
            onToggleReplace={() => setFindBar((bar) => bar && { ...bar, replace: !bar.replace })}
            onReplace={() =>
              setFindBar((bar) => ({
                replace: true,
                seq: (bar?.seq ?? 0) + 1,
                findSeq: bar?.findSeq ?? 0,
              }))
            }
            onClose={() => setFindBar(null)}
          />
        )}
        <EditorContent editor={editor} className="av-editor-scroll" />
        {exOpen && editor && (
          <ExBar
            onRun={(cmd) => dispatchCommand(cmd)}
            onGotoBlock={(n) => {
              const ed = editorRef.current;
              if (!ed) return;
              const pos = blockStart(ed.state.doc, n);
              ed.view.dispatch(
                ed.state.tr
                  .setSelection(Selection.near(ed.state.doc.resolve(pos)))
                  .scrollIntoView(),
              );
            }}
            onClearHighlights={() => {
              const ed = editorRef.current;
              if (ed) clearFind(ed);
            }}
            onNotify={(msg) => props.onNotify?.(msg)}
            onClose={() => {
              setExOpen(false);
              // `:link` opens its popover after this close; the ex input's
              // blur-driven second close must not pull focus back out of it.
              // The same goes for `:turn`, `:lang` and `:math` (.av-pop).
              if (document.activeElement?.closest(`${LINK_EDITOR_SELECTOR}, .av-pop`)) return;
              editorRef.current?.view.focus();
            }}
          />
        )}
      </div>
      <StatusBar
        modeClass={props.vimMode ? "mode-" + mode : "mode-text"}
        modeLabel={props.vimMode ? (MODE_LABEL[mode] ?? mode) : "TEXT"}
        pendingLabel={props.vimMode ? pending : ""}
        fileLabel={props.fileLabel}
        stat={shownStat}
        onSave={() => {
          const ed = editorRef.current;
          if (ed) props.onSave(serializeNow(ed));
        }}
      />
    </div>
  );
}

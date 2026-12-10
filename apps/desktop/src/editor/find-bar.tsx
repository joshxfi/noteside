// find-bar.tsx — the docked in-note find UI over find.ts. Top-docked like the
// old CM search panel; Enter/Shift-Enter (or the arrow buttons) cycle, Esc
// closes the BAR but leaves the query and its highlights lit (hlsearch
// parity — F3 keeps working; clearing is the ✕ button or an empty query).
//
// The chevron (or the replace command, Mod-Alt-f / `:replace`) shows a second
// row: Enter there replaces the current match and moves to the next, Mod-Enter
// replaces all. Match case, whole word and regex are toggle buttons, and
// Alt-C / Alt-W / Alt-R toggle them while focus is anywhere in the bar.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Editor } from "@tiptap/core";
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconLetterCase,
  IconLetterW,
  IconRegex,
  IconX,
} from "@tabler/icons-react";
import {
  type ChordOverrides,
  chordLabel,
  COMMANDS,
  commandForEvent,
  editorChordMap,
  effectiveChord,
} from "./commands";
import {
  clearFind,
  currentFindOptions,
  currentFindQuery,
  DEFAULT_FIND_OPTIONS,
  type FindOptions,
  findCounts,
  findNext,
  findPrev,
  makeQuery,
  replaceAll,
  replaceCurrent,
  setFindQuery,
} from "./find";
import { modActive } from "./platform";

// Kept for the session, like the finder's last query: the next bar (in this
// note or another) starts with the same replacement and options.
let lastReplace = "";
let lastOptions: FindOptions = DEFAULT_FIND_OPTIONS;

const OPTION_KEYS: Record<string, keyof FindOptions> = {
  KeyC: "caseSensitive",
  KeyW: "wholeWord",
  KeyR: "regexp",
};

const OPTIONS: { key: keyof FindOptions; label: string; chord: string; Icon: typeof IconX }[] = [
  { key: "caseSensitive", label: "Match case", chord: "Alt-c", Icon: IconLetterCase },
  { key: "wholeWord", label: "Whole word", chord: "Alt-w", Icon: IconLetterW },
  { key: "regexp", label: "Regular expression", chord: "Alt-r", Icon: IconRegex },
];

/** The selected text when it is one non-blank line, else null. */
function selectionQuery(editor: Editor): string | null {
  const { from, to, empty } = editor.state.selection;
  if (empty) return null;
  const text = editor.state.doc.textBetween(from, to, "\n");
  return text.trim() && !text.includes("\n") ? text : null;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Title (chord)" when the command has a chord, else the title. */
function tipFor(id: string, title: string, overrides?: ChordOverrides): string {
  const cmd = COMMANDS.find((c) => c.id === id);
  const chord = cmd && effectiveChord(cmd, overrides);
  return chord ? `${title} (${chordLabel(chord)})` : title;
}

export function FindBar(props: {
  editor: Editor;
  /** vim: the cursor parks ON a match, so Enter searches from past it. */
  skipCurrent?: boolean;
  /** Show the replace row. */
  replace: boolean;
  /** Bumps on every replace command: focus moves to the replace row. */
  replaceSeq: number;
  /** Bumps on every find command while the bar is open: focus returns to the
   *  find input with its text selected. */
  findSeq: number;
  chordOverrides?: ChordOverrides;
  onToggleReplace: () => void;
  /** The replace command, run from inside the bar. */
  onReplace: () => void;
  onClose: () => void;
}) {
  const { editor } = props;
  const next = () => findNext(editor, props.skipCurrent);
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  // A one-line selection seeds the query (the find bar convention); else the
  // last query, still lit (hlsearch parity). Read here, applied on mount.
  // The lit query's options win over the session's, since vim's * and # set
  // their own.
  const [options, setOptions] = useState<FindOptions>(() =>
    currentFindQuery(editor) ? currentFindOptions(editor) : lastOptions,
  );
  const [seed] = useState(() => {
    const text = selectionQuery(editor);
    return text !== null && options.regexp ? escapeRegExp(text) : text;
  });
  const [query, setQuery] = useState(() => seed ?? currentFindQuery(editor));
  const [replaceText, setReplaceText] = useState(lastReplace);
  const [counts, setCounts] = useState<[number, number]>(() => findCounts(editor));
  // "Replaced 12" after Replace all, until the next edit to the bar's inputs.
  const [message, setMessage] = useState<string | null>(null);
  const invalid = useMemo(
    () => options.regexp && query !== "" && !makeQuery(query, options).valid,
    [query, options],
  );

  // Identity-stable when nothing changed: this runs on EVERY editor
  // transaction while the bar is open (caret moves included), and a fresh
  // tuple each time re-rendered the bar per keystroke.
  const refresh = () =>
    setCounts((prev) => {
      const fresh = findCounts(editor);
      return prev[0] === fresh[0] && prev[1] === fresh[1] ? prev : fresh;
    });

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    // count updates ride the editor's own transactions (matches move on edits)
    const onTr = () => refresh();
    editor.on("transaction", onTr);
    // subscribed first, so the seed's own transaction refreshes the count
    if (seed !== null && seed !== currentFindQuery(editor)) setFindQuery(editor, seed, options);
    return () => {
      editor.off("transaction", onTr);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The replace command: show the row (the editor already did) and focus it.
  // With no query yet, the find input keeps focus, since that comes first.
  useEffect(() => {
    if (props.replaceSeq === 0) return;
    const target = inputRef.current?.value ? replaceRef.current : inputRef.current;
    target?.focus();
    target?.select();
  }, [props.replaceSeq]);

  useEffect(() => {
    if (props.findSeq === 0) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [props.findSeq]);

  const apply = (q: string, opts: FindOptions = options) => {
    setQuery(q);
    setMessage(null);
    setFindQuery(editor, q, opts);
    refresh();
  };

  const toggleOption = (key: keyof FindOptions) => {
    const opts = { ...options, [key]: !options[key] };
    setOptions(opts);
    lastOptions = opts;
    apply(query, opts);
  };

  const close = () => {
    props.onClose();
    editor.view.focus();
  };

  const runReplace = () => {
    setMessage(null);
    replaceCurrent(editor, replaceText);
    refresh();
  };

  const runReplaceAll = () => {
    const n = replaceAll(editor, replaceText);
    setMessage(n === 0 ? "No matches" : `Replaced ${n}`);
    refresh();
  };

  // Keys for the whole bar: inputs and buttons alike.
  const onBarKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    // Alt-C/W/R: matched by physical key, since macOS composes Option-c to "ç"
    const opt = OPTION_KEYS[e.code];
    if (opt && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      toggleOption(opt);
      return;
    }
    // The bar's own commands, at their (possibly rebound) chords: the find
    // chord closes the bar, the replace chord moves to the replace row.
    const cmd = commandForEvent(editorChordMap(props.chordOverrides), e);
    if (cmd?.editor === "search") {
      e.preventDefault();
      close();
    } else if (cmd?.editor === "replace") {
      e.preventDefault();
      props.onReplace();
    }
  };

  const countText = invalid
    ? "invalid regex"
    : (message ??
      (counts[1] === 0
        ? query
          ? "No matches"
          : ""
        : counts[0]
          ? `${counts[0]}/${counts[1]}`
          : `${counts[1]} ${counts[1] === 1 ? "match" : "matches"}`));

  return (
    <div className="av-find" onKeyDown={onBarKeyDown}>
      <button
        type="button"
        className="av-find-btn av-find-toggle"
        title={tipFor(
          "replace",
          props.replace ? "Hide replace" : "Show replace",
          props.chordOverrides,
        )}
        aria-label="Show replace"
        aria-expanded={props.replace}
        aria-controls="av-find-replace-row"
        onMouseDown={(e) => e.preventDefault()}
        onClick={props.onToggleReplace}
      >
        {props.replace ? (
          <IconChevronDown size={15} aria-hidden="true" />
        ) : (
          <IconChevronRight size={15} aria-hidden="true" />
        )}
      </button>
      <div className="av-find-rows">
        <div className="av-find-row">
          <input
            ref={inputRef}
            className="av-find-input"
            type="text"
            placeholder="find in note"
            aria-label="Find in note"
            aria-invalid={invalid || undefined}
            spellCheck={false}
            value={query}
            onChange={(e) => apply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setMessage(null);
                if (e.shiftKey) findPrev(editor);
                else next();
                refresh();
              }
            }}
          />
          <span className="av-find-opts">
            {OPTIONS.map(({ key, label, chord, Icon }) => (
              <button
                key={key}
                type="button"
                className="av-find-btn av-find-opt"
                title={`${label} (${chordLabel(chord)})`}
                aria-label={label}
                aria-pressed={options[key]}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggleOption(key)}
              >
                <Icon size={15} aria-hidden="true" />
              </button>
            ))}
          </span>
          <span className="av-find-count" role="status">
            {countText}
          </span>
          <button
            type="button"
            className="av-find-btn"
            title="previous match (Shift-Enter)"
            aria-label="Previous match"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setMessage(null);
              findPrev(editor);
              refresh();
            }}
          >
            <IconChevronLeft size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="av-find-btn"
            title="next match (Enter)"
            aria-label="Next match"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setMessage(null);
              next();
              refresh();
            }}
          >
            <IconChevronRight size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="av-find-btn av-find-close"
            title="clear highlights and close"
            aria-label="Clear highlights and close"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              clearFind(editor);
              close();
            }}
          >
            <IconX size={15} aria-hidden="true" />
          </button>
        </div>
        {props.replace && (
          <div className="av-find-row" id="av-find-replace-row">
            <input
              ref={replaceRef}
              className="av-replace-input"
              type="text"
              placeholder="replace with"
              aria-label="Replace with"
              spellCheck={false}
              value={replaceText}
              onChange={(e) => {
                setReplaceText(e.target.value);
                lastReplace = e.target.value;
                setMessage(null);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (modActive(e)) runReplaceAll();
                else runReplace();
              }}
            />
            <button
              type="button"
              className="av-find-btn av-find-text"
              title="replace this match and go to the next (Enter)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={runReplace}
            >
              Replace
            </button>
            <button
              type="button"
              className="av-find-btn av-find-text"
              title={`replace every match (${chordLabel("Mod-Enter")})`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={runReplaceAll}
            >
              Replace all
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

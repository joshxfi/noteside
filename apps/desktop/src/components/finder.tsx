// Fuzzy finder overlay. Default "All" mode merges fuzzy file/title matches with
// content matches in one list; Files / Content narrow it. Queries the backend
// (Rust nucleo + content scan, or the mock) with a short debounce; the preview
// pane reads selected note text from the backend's in-memory preview path.
import { createElement, memo, useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { backend, type ContentHit, type FileHit, type GrepMode } from "../backend";
import { clampStep, listStep, pointerMoved, rangesFrom, scrollRowIntoView } from "./list-nav";

const GREP_MODES: GrepMode[] = ["plain", "regex", "fuzzy"];

type Range = [number, number];

function hl(str: string, ranges?: Range[]): ReactNode {
  if (!ranges || !ranges.length) return str;
  const out: ReactNode[] = [];
  let i = 0;
  ranges.forEach((r, k) => {
    const [s, e] = r;
    if (s > i) out.push(str.slice(i, s));
    out.push(createElement("mark", { key: k, className: "fnd-hl" }, str.slice(s, e)));
    i = e;
  });
  if (i < str.length) out.push(str.slice(i));
  return out;
}

const rangesFromPositions = rangesFrom;

/** `text` with the characters at `positions` marked like the finder's hits.
 *  The other pickers use it for fuzzyMatch positions. */
export function Marked({ text, positions }: { text: string; positions: readonly number[] }) {
  return <>{hl(text, rangesFrom(positions))}</>;
}

function FileRow({ item }: { item: FileHit }) {
  const path = item.path;
  const bStart = path.lastIndexOf("/") + 1;
  const dir = path.slice(0, bStart);
  const name = path.slice(bStart);
  const filenameTitle = name.replace(/\.md$/i, "");
  const showTitle = item.title && item.title !== name && item.title !== filenameTitle;
  const titleRanges = rangesFromPositions(item.titlePositions);
  const nameRanges = rangesFromPositions(
    item.positions.filter((p) => p >= bStart).map((p) => p - bStart),
  );
  const dirRanges = rangesFromPositions(item.positions.filter((p) => p < bStart));
  return (
    <>
      <span className="fnd-name">
        {showTitle ? hl(item.title, titleRanges) : hl(name, nameRanges)}
      </span>
      {showTitle ? (
        <span className="fnd-path">{hl(path, rangesFromPositions(item.positions))}</span>
      ) : dir ? (
        <span className="fnd-path">{hl(dir, dirRanges)}</span>
      ) : null}
      {item.pinned ? (
        <span className="fnd-frec" title="pinned">
          pinned
        </span>
      ) : null}
    </>
  );
}

function GrepRow({ item }: { item: ContentHit }) {
  const lead = item.line.length - item.line.trimStart().length;
  const text = item.line.slice(lead);
  const ranges = item.ranges
    .filter(([, e]) => e > lead)
    .map(([s, e]) => [Math.max(0, s - lead), e - lead] as Range);
  // The folder tells apart same-titled notes; it is the first part to give up
  // width, then the title. ":line" always shows.
  const slash = item.path.lastIndexOf("/");
  const dir = slash >= 0 ? item.path.slice(0, slash + 1) : "";
  return (
    <>
      <span className="fnd-grepline">{hl(text, ranges)}</span>
      <span className="fnd-loc">
        {dir && <span className="fnd-locdir">{dir}</span>}
        <span className="fnd-loctitle">{item.title}</span>
        <span className="fnd-locline">:{item.lineNumber}</span>
      </span>
    </>
  );
}

// Rows and preview lines are memo'd so a selection move re-renders only the two
// rows whose `selected`/`isMatch` flipped, not every row (up to 400 in "all"
// mode) or every preview line.
const ResultRow = memo(function ResultRow({
  item,
  index,
  selected,
  onHover,
  onPick,
}: {
  item: FileHit | ContentHit;
  index: number;
  selected: boolean;
  onHover: (index: number, e: { clientX: number; clientY: number }) => void;
  onPick: (item: FileHit | ContentHit) => void;
}) {
  return (
    <div
      id={`fnd-opt-${index}`}
      role="option"
      aria-selected={selected}
      className={"fnd-row" + (selected ? " is-sel" : "")}
      // enter + move: a stationary pointer over a row that changed underneath it
      // (keyboard nav, re-filter) re-syncs on entry, not only on jiggle
      onMouseEnter={(e) => !selected && onHover(index, e)}
      onMouseMove={(e) => !selected && onHover(index, e)}
      // preventDefault keeps the query input focused; committing on click (not
      // mousedown) restores the press-then-drag-away cancel gesture
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick(item)}
    >
      {"lineNumber" in item ? <GrepRow item={item} /> : <FileRow item={item} />}
    </div>
  );
});

const PrevLine = memo(function PrevLine({
  text,
  isMatch,
  ranges,
}: {
  text: string;
  isMatch: boolean;
  ranges: Range[] | null;
}) {
  return (
    <div className={"fnd-prevline" + (isMatch ? " is-match" : "")}>
      {isMatch && ranges ? hl(text, ranges) : text || "​"}
    </div>
  );
});

// Truncation indicator bracketing the preview window; never carries is-match,
// so the scroll-to-match querySelector cannot land on it.
function PrevMore({ count }: { count: number }) {
  return (
    <div className="fnd-prevline fnd-prevmore">
      ··· {count} more {count === 1 ? "line" : "lines"} ···
    </div>
  );
}

// Preview renders a window of ±PREVIEW_RADIUS lines around the match instead of
// the whole note (a 10k-line note would otherwise reconcile 10k divs per
// arrow-key). The window is clamped to the note, so notes that fit entirely
// (≤ 2·RADIUS+1 lines) render in full — pixel-identical to the unwindowed list.
const PREVIEW_RADIUS = 150;

function Preview({
  path,
  lines,
  activeLine,
  ranges,
  stale,
  message,
}: {
  path: string | null;
  lines: string[] | null;
  activeLine: number | null;
  ranges: Range[] | null;
  /** The note shown is the previous selection's, dimmed while the new one loads. */
  stale: boolean;
  /** Shown in place of a note: "no matches", or an error (is-error). */
  message: { text: string; error?: boolean } | null;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = bodyRef.current;
    const el = c?.querySelector<HTMLElement>(".fnd-prevline.is-match");
    if (!c || !el) return;
    const top = el.offsetTop,
      bottom = top + el.offsetHeight;
    if (top < c.scrollTop + 24) c.scrollTop = Math.max(0, top - 24);
    else if (bottom > c.scrollTop + c.clientHeight - 24) c.scrollTop = bottom - c.clientHeight + 24;
  }, [activeLine, path]);
  if (message || !path || !lines) {
    return (
      <div className="fnd-preview">
        {message && (
          <div className={"fnd-prevempty" + (message.error ? " is-error" : "")}>{message.text}</div>
        )}
      </div>
    );
  }
  const size = Math.min(lines.length, 2 * PREVIEW_RADIUS + 1);
  const start = Math.min(Math.max(0, (activeLine ?? 1) - 1 - PREVIEW_RADIUS), lines.length - size);
  return (
    <div className={"fnd-preview" + (stale ? " is-stale" : "")}>
      <div className="fnd-prevhead">{path}</div>
      <div className="fnd-prevbody" ref={bodyRef}>
        {start > 0 && <PrevMore count={start} />}
        {lines.slice(start, start + size).map((ln, i) => {
          const isMatch = activeLine === start + i + 1;
          // Absolute line index as key: when the window slides, overlapping
          // lines keep identity and their memo'd renders are skipped.
          return (
            <PrevLine
              key={start + i}
              text={ln}
              isMatch={isMatch}
              ranges={isMatch ? ranges : null}
            />
          );
        })}
        {start + size < lines.length && <PrevMore count={lines.length - start - size} />}
      </div>
    </div>
  );
}

type Mode = "all" | "files" | "content";
const MODES: Mode[] = ["all", "files", "content"];

function itemKey(item: FileHit | ContentHit): string {
  return "lineNumber" in item
    ? `content:${item.path}:${item.lineNumber}:${item.line}`
    : `file:${item.path}`;
}

export interface FinderProps {
  initialMode: Mode;
  onClose: () => void;
  onOpen: (path: string, line: number) => void;
}

// What the finder had when it last closed. Module scope, written from the
// change handlers (no re-render while typing), read once when it reopens.
let remembered: { query: string; grepMode: GrepMode } = { query: "", grepMode: "plain" };

type Hit = FileHit | ContentHit;

/** The results of one search, tagged with the query they answer. */
interface Results {
  key: string;
  items: Hit[];
  error: boolean;
}

const searchKey = (mode: Mode, grepMode: GrepMode, query: string) =>
  `${mode}\u0001${grepMode}\u0001${query}`;

export function Finder({ initialMode, onClose, onOpen }: FinderProps) {
  const [mode, setMode] = useState<Mode>(initialMode || "all");
  const [grepMode, setGrepMode] = useState<GrepMode>(remembered.grepMode);
  const [query, setQuery] = useState(remembered.query);
  const [sel, setSel] = useState(0);
  // Items lag the query by the debounce + IPC. `results.key` says which query
  // they answer, so render can tell a stale list from a current one.
  const [results, setResults] = useState<Results>({ key: "", items: [], error: false });
  const items = results.items;
  const key = searchKey(mode, grepMode, query);
  const stale = results.key !== key;
  // The last preview fetched, and the path whose fetch failed.
  const [preview, setPreview] = useState<{ path: string; lines: string[] } | null>(null);
  const [previewFailed, setPreviewFailed] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // An Enter pressed while the list was stale: the search it waits for, and the
  // row to open once those results land.
  const pendingOpen = useRef<{ key: string; index: number } | null>(null);
  // True when the user arrowed the selection after the latest query edit. Results
  // landing then keep the selection; otherwise they reset it to the top row.
  const movedSinceEdit = useRef(false);
  const firstSearch = useRef(true);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  });
  const listRef = useRef<HTMLDivElement>(null);
  // Preview text per path for this overlay session (moving across many hits in
  // one file stays cheap). A stable Map held in state — mutated only when a
  // fetch lands — so render may read it: a cache hit shows synchronously.
  const [previewCache] = useState(() => new Map<string, string[]>());
  // True while the selection was last moved by the pointer. Auto-scroll must
  // only chase keyboard-driven selection — scrolling under a hovering pointer
  // would move a new row under the cursor and re-fire the hover (a feedback loop).
  const selByPointer = useRef(false);
  const moved = useRef(pointerMoved());

  useEffect(() => {
    inputRef.current?.focus();
  }, [mode]);
  // A restored query opens fully selected, so typing replaces it.
  useEffect(() => {
    inputRef.current?.select();
  }, []);

  // Debounced search. "all" merges fuzzy file/title matches with content
  // matches. The first search of each open runs at once (the restored or empty
  // query), so the list never starts on a blank 80ms frame.
  useEffect(() => {
    let alive = true;
    const run = async () => {
      let next: Results;
      try {
        let result: Hit[];
        if (mode === "files") {
          result = await backend.searchFiles(query);
        } else if (mode === "content") {
          result = await backend.searchContent(query, grepMode);
        } else {
          const [files, content] = await Promise.all([
            backend.searchFiles(query),
            query.trim()
              ? backend.searchContent(query, "plain")
              : Promise.resolve<ContentHit[]>([]),
          ]);
          result = [...files, ...content]; // files (open-by-name) first, then content
        }
        next = { key, items: result, error: false };
      } catch {
        // an invalid regex, or a failed IPC: say so rather than "no matches"
        next = { key, items: [], error: true };
      }
      if (!alive) return;
      const pending = pendingOpen.current;
      pendingOpen.current = null;
      if (pending?.key === key && next.items.length) {
        const hit = next.items[Math.min(pending.index, next.items.length - 1)];
        onOpenRef.current(hit.path, "lineNumber" in hit ? hit.lineNumber : 0);
        return;
      }
      setResults(next);
      if (movedSinceEdit.current) {
        setSel((s) => Math.max(0, Math.min(s, next.items.length - 1)));
      } else {
        selByPointer.current = false; // programmatic reset — scrolling may resync
        setSel(0);
      }
    };
    if (firstSearch.current) {
      firstSearch.current = false;
      void run();
      return () => {
        alive = false;
      };
    }
    const id = setTimeout(() => void run(), 80);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [key, mode, grepMode, query]);

  const selItem = items[sel];
  const selPath = selItem?.path ?? null;

  // A query, mode or grep-mode change: a pending Enter no longer applies, and
  // the next results start at the top row.
  const edited = () => {
    pendingOpen.current = null;
    movedSinceEdit.current = false;
  };
  const changeQuery = (value: string) => {
    edited();
    remembered = { ...remembered, query: value };
    setQuery(value);
  };
  const changeMode = (m: Mode) => {
    edited();
    setMode(m);
  };
  const cycleGrepMode = () => {
    const g = GREP_MODES[(GREP_MODES.indexOf(grepMode) + 1) % GREP_MODES.length];
    edited();
    remembered = { ...remembered, grepMode: g };
    setGrepMode(g);
  };

  // keep selection in view (keyboard moves only — see selByPointer)
  useEffect(() => {
    if (!selByPointer.current) scrollRowIntoView(listRef.current, sel);
  }, [sel, items]);

  const hoverSel = useCallback((i: number, e: { clientX: number; clientY: number }) => {
    if (!moved.current(e)) return; // synthetic hover under a stationary cursor
    // No movedSinceEdit here: a pointer nudge during a pending search must not
    // pin the selection (or a pending Enter) to that row number in new results.
    selByPointer.current = true;
    setSel(i);
  }, []);

  // Lazily load preview text from the backend's cached path on a cache MISS.
  // Misses debounce ~40ms so key-repeat across many files coalesces into one
  // IPC for the file the selection lands on; the cleanup's alive flag drops
  // late responses for a file that is no longer selected.
  useEffect(() => {
    if (!selPath || previewCache.has(selPath)) return;
    let alive = true;
    const id = setTimeout(() => {
      backend
        .previewNote(selPath)
        .then((doc) => {
          if (!alive) return;
          const lines = doc.body.split("\n");
          previewCache.set(selPath, lines);
          setPreview({ path: selPath, lines });
          setPreviewFailed((f) => (f === selPath ? null : f));
        })
        .catch(() => alive && setPreviewFailed(selPath));
    }, 40);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [selPath, previewCache]);
  // What the pane shows for the CURRENT selection, derived at render rather
  // than synced through state on every selection move: a cache hit at once; an
  // error if its load failed; while it loads, the last fetched note dimmed (so
  // holding ↓ across uncached hits doesn't flash an empty pane); with nothing
  // selected, "no matches" once a non-empty query's results have landed.
  const cachedLines = selPath ? previewCache.get(selPath) : undefined;
  const previewLoading = !!selPath && !cachedLines && previewFailed !== selPath;
  const shownPreview = selPath && cachedLines ? { path: selPath, lines: cachedLines } : preview;
  const previewMessage =
    selPath && previewFailed === selPath && !cachedLines
      ? { text: "couldn't load preview", error: true }
      : !selPath && query.trim() && !stale && !results.error
        ? { text: "no matches" }
        : !selPath
          ? { text: "" }
          : null;

  const pick = useCallback(
    (item: Hit) => onOpen(item.path, "lineNumber" in item ? item.lineNumber : 0),
    [onOpen],
  );

  // Enter on a stale list would open a row from the previous query ("meet" +
  // a fast Enter opened the old top row). Wait for this query's results.
  const open = () => {
    if (stale) pendingOpen.current = { key, index: movedSinceEdit.current ? sel : 0 };
    else if (selItem) pick(selItem);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return; // IME composition owns Enter/arrows
    selByPointer.current = false; // any key = keyboard intent; auto-scroll resumes
    // Tab is the finder's own key here (mode / grep mode), not a list step.
    // Home/End are left to the input for editing the query text (conventional).
    const step = listStep(e);
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (step !== null) {
      e.preventDefault();
      movedSinceEdit.current = true;
      setSel((s) => clampStep(s, step, items.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      open();
    } else if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      changeMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]);
    } else if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      if (mode === "content") cycleGrepMode();
    }
  };

  const selGrep = selItem && "lineNumber" in selItem ? (selItem as ContentHit) : null;
  const emptyText = results.error
    ? mode === "content" && grepMode === "regex"
      ? "that pattern isn't valid"
      : "search failed"
    : query
      ? "no matches"
      : "type to search your notebook";

  return (
    <div className="fnd-scrim" onMouseDown={onClose}>
      <div
        className="fnd-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Find"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="fnd-head">
          <span className="fnd-promptchar">{mode === "content" ? "grep" : "find"} ›</span>
          <input
            ref={inputRef}
            className="fnd-input"
            value={query}
            spellCheck={false}
            role="combobox"
            aria-controls="fnd-listbox"
            aria-expanded={items.length > 0}
            aria-autocomplete="list"
            aria-activedescendant={items.length > 0 ? `fnd-opt-${sel}` : undefined}
            placeholder={
              mode === "content"
                ? "search note contents…"
                : mode === "files"
                  ? "fuzzy file name…"
                  : "search files and contents…"
            }
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {mode === "content" && (
            <button
              type="button"
              className="fnd-grepmode"
              tabIndex={-1}
              title="cycle grep mode (Shift-Tab)"
              onMouseDown={(e) => e.preventDefault()} // keep the query input focused
              onClick={cycleGrepMode}
            >
              {grepMode}
            </button>
          )}
          <div className="fnd-tabs">
            {MODES.map((m) => (
              <button
                key={m}
                className={"fnd-tab" + (mode === m ? " is-on" : "")}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => changeMode(m)}
              >
                {m === "all" ? "All" : m === "files" ? "Files" : "Content"}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="fnd-x"
            tabIndex={-1}
            aria-label="close"
            title="close (Esc)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="fnd-body">
          <div
            className="fnd-list"
            ref={listRef}
            id="fnd-listbox"
            role="listbox"
            aria-label="Search results"
          >
            {items.length === 0
              ? // Blank until this query's results land, so a pending search
                // never flashes "no matches".
                !stale && (
                  <div className={"fnd-empty" + (results.error ? " is-error" : "")}>
                    {emptyText}
                  </div>
                )
              : items.map((item, i) => (
                  <ResultRow
                    key={itemKey(item)}
                    item={item}
                    index={i}
                    selected={i === sel}
                    onHover={hoverSel}
                    onPick={pick}
                  />
                ))}
          </div>
          <Preview
            path={shownPreview?.path ?? null}
            lines={shownPreview?.lines ?? null}
            // the dimmed previous note must not light up the new hit's line number
            activeLine={selGrep && !previewLoading ? selGrep.lineNumber : null}
            ranges={selGrep && !previewLoading ? selGrep.ranges : null}
            stale={previewLoading}
            message={previewMessage}
          />
        </div>

        <div className="fnd-foot">
          <span className="fnd-hint">
            <b>↑↓</b> move · <b>↵</b> open · <b>⇥</b> filter ·{" "}
            {mode === "content" ? (
              <>
                <b>⇧⇥</b> grep mode ·{" "}
              </>
            ) : null}
            <b>Esc</b> close
          </span>
          <span className="fnd-count">
            {items.length} {items.length === 1 ? "result" : "results"}
          </span>
        </div>
      </div>
    </div>
  );
}

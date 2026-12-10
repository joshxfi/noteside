// list-nav.ts — tiny shared helpers for the keyboard-driven lists (finder,
// command palette, theme picker, notebook switcher, sidebar). No React.
import type { Command } from "../editor/commands";

/** True if `q` is a subsequence of `text` (the overlays' fuzzy filter). */
export function subseq(q: string, text: string): boolean {
  if (!q) return true;
  const t = text.toLowerCase();
  let i = 0;
  for (let j = 0; j < t.length && i < q.length; j++) if (t[j] === q[i]) i++;
  return i === q.length;
}

/** A fuzzy match: a rank score and the matched UTF-16 indices into the text. */
export interface FuzzyMatch {
  score: number;
  positions: number[];
}

// Lowercase one UTF-16 unit at a time, keeping a unit whose lowercase form has
// a different length ("İ" → "i̇") as it is, so every index in the folded string
// still points at the same character of the original.
function fold(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const l = c.toLowerCase();
    out += l.length === 1 ? l : c;
  }
  return out;
}

const ALNUM = /[\p{L}\p{N}]/u;

/** True when `text[i]` starts a word: the first character, one after a
 *  non-alphanumeric, or an uppercase letter after a lowercase one (camelCase). */
function wordStart(text: string, i: number): boolean {
  if (i === 0) return true;
  const p = text[i - 1];
  if (!ALNUM.test(p)) return true;
  const c = text[i];
  return p !== p.toUpperCase() && c !== c.toLowerCase();
}

/** True if q[k..] is a subsequence of t[from..]. */
function fits(t: string, q: string, k: number, from: number): boolean {
  let j = from;
  for (; k < q.length; k++) {
    const at = t.indexOf(q[k], j);
    if (at < 0) return false;
    j = at + 1;
  }
  return true;
}

/**
 * Score `query` against `text`, case-insensitively, or null when it doesn't
 * match. Scores fall in four bands, so a better kind of match always outranks a
 * worse one: a prefix (300+), a substring at a word start (200+), any other
 * substring (100+), and a scattered subsequence (0–99, more for word starts
 * and runs, less for gaps). Within a band an earlier hit and a shorter text
 * rank higher. Positions are UTF-16 indices into `text`, ready for highlighting.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = fold(query);
  if (!q) return { score: 0, positions: [] };
  const t = fold(text);
  let best = -1;
  let band = 0;
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1)) {
    const b = i === 0 ? 3 : wordStart(text, i) ? 2 : 1;
    if (b > band) {
      band = b;
      best = i;
      if (b >= 2) break; // a later hit can't be a prefix
    }
  }
  if (best >= 0) {
    const positions = Array.from({ length: q.length }, (_, k) => best + k);
    return { score: band * 100 + 90 - Math.min(89, best + text.length * 0.1), positions };
  }
  // Scattered: leftmost greedy, except that a character which neither extends
  // the current run nor starts a word jumps ahead to the next word start that
  // still leaves room for the rest of the query.
  const positions: number[] = [];
  let j = 0;
  for (let k = 0; k < q.length; k++) {
    let at = t.indexOf(q[k], j);
    if (at < 0) return null;
    const prev = positions[positions.length - 1];
    if (at !== prev + 1 && !wordStart(text, at)) {
      for (let w = t.indexOf(q[k], at + 1); w >= 0; w = t.indexOf(q[k], w + 1)) {
        if (wordStart(text, w)) {
          if (fits(t, q, k + 1, w + 1)) at = w;
          break;
        }
      }
    }
    positions.push(at);
    j = at + 1;
  }
  let s = 50;
  for (let i = 0; i < positions.length; i++) {
    if (wordStart(text, positions[i])) s += 8;
    if (i > 0 && positions[i] === positions[i - 1] + 1) s += 5;
  }
  const gaps = positions[positions.length - 1] - positions[0] + 1 - positions.length;
  s -= gaps * 0.5 + positions[0] * 0.5 + text.length * 0.05;
  return { score: Math.max(0, Math.min(99, s)), positions };
}

/** One searchable text of an item, for rankFuzzy. */
export interface RankField {
  text: string;
  /** Added to the field's score: 0 for the primary field, negative for a
   *  weaker tier such as a group name or an alias. */
  offset?: number;
  /** The lowest raw score that counts as a match (100 = contiguous only). */
  min?: number;
}

/** One ranked row: the item, its best score, which field won, and where. */
export interface Ranked<T> {
  item: T;
  score: number;
  /** Index into `fields(item)` of the field that scored best. */
  field: number;
  positions: number[];
}

/**
 * Filter and rank `items` by `query` over the texts `fields(item)` lists. The
 * sort is stable, so ties keep the input order, and an empty query returns
 * every item in its input order.
 */
export function rankFuzzy<T>(
  items: readonly T[],
  query: string,
  fields: (item: T) => readonly RankField[],
): Ranked<T>[] {
  const q = query.trim();
  if (!q) return items.map((item) => ({ item, score: 0, field: 0, positions: [] }));
  const out: Ranked<T>[] = [];
  for (const item of items) {
    let top: Ranked<T> | null = null;
    const fs = fields(item);
    for (let field = 0; field < fs.length; field++) {
      const f = fs[field];
      const m = fuzzyMatch(q, f.text);
      if (!m || m.score < (f.min ?? 0)) continue;
      const score = m.score + (f.offset ?? 0);
      if (!top || score > top.score) top = { item, score, field, positions: m.positions };
    }
    if (top) out.push(top);
  }
  return out.sort((a, b) => b.score - a.score);
}

/** rankCommands field order: title (0), group (1), then each ex name. */
export const EX_FIELD = 2;

/**
 * Filter and rank the command palette's commands. The title counts most; an
 * ex name ("mkdir", "foldall", "colorscheme") ranks below a title match of the
 * same kind, and the group name below both. Ties keep the command-table order.
 */
export function rankCommands(commands: readonly Command[], query: string): Ranked<Command>[] {
  return rankFuzzy(commands, query, (c) => [
    { text: c.title },
    { text: c.group, offset: -290 },
    ...(c.ex ?? []).map((x) => ({ text: x, offset: -110 })),
  ]);
}

/** Contiguous [start, end) highlight ranges from sorted match positions. */
export function rangesFrom(positions: readonly number[]): [number, number][] {
  const r: [number, number][] = [];
  for (const p of positions) {
    const last = r[r.length - 1];
    if (last && p === last[1]) last[1] = p + 1;
    else r.push([p, p + 1]);
  }
  return r;
}

/** Rows a PageUp / PageDown moves. */
export const PAGE_STEP = 10;

/**
 * How far a key moves a list selection, or null when it isn't a list move.
 * ↓ and Ctrl-n step down, ↑ and Ctrl-p step up, PageDown and PageUp move a
 * page. With `tab`, Tab and Shift-Tab step like ↓ and ↑: a single-input
 * picker has nowhere else for focus to go, and a Tab that walks out of the
 * overlay leaves it open but deaf to Esc and the arrows.
 */
export function listStep(
  e: { key: string; ctrlKey: boolean; shiftKey: boolean },
  opts: { tab?: boolean } = {},
): number | null {
  if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) return 1;
  if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) return -1;
  if (e.key === "PageDown") return PAGE_STEP;
  if (e.key === "PageUp") return -PAGE_STEP;
  if (opts.tab && e.key === "Tab") return e.shiftKey ? -1 : 1;
  return null;
}

/** `i + delta`, clamped to a list of `count` rows (0 for an empty list). */
export function clampStep(i: number, delta: number, count: number): number {
  return Math.max(0, Math.min(count - 1, i + delta));
}

/** The next index when focus cycles through `count` elements, wrapping at both
 *  ends. `at` < 0 means focus is outside them: forward lands on the first,
 *  backward on the last. -1 when there is nothing to focus. */
export function cycleIndex(at: number, count: number, dir: 1 | -1): number {
  if (count <= 0) return -1;
  if (at < 0) return dir > 0 ? 0 : count - 1;
  return (at + dir + count) % count;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * Keep Tab inside a modal panel. On Tab or Shift-Tab, focus moves to the next
 * or previous focusable element in `panel`, wrapping, and the call returns
 * true. The move is done by hand rather than left to the browser, because
 * WebKit's default Tab order skips buttons under a macOS setting. Elements with
 * tabIndex -1 are skipped. With nothing focusable, the panel itself takes focus.
 */
export function trapTab(
  e: { key: string; shiftKey: boolean; preventDefault(): void },
  panel: HTMLElement | null,
): boolean {
  if (e.key !== "Tab" || !panel) return false;
  e.preventDefault();
  const els = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0,
  );
  const next = cycleIndex(
    els.indexOf(document.activeElement as HTMLElement),
    els.length,
    e.shiftKey ? -1 : 1,
  );
  (els[next] ?? panel).focus();
  return true;
}

/** Parent directory of an absolute path, with either separator. "/a/b" gives
 *  "/a", "/a" gives "/", "C:\a\b" gives "C:\a", "C:\a" gives "C:\". A path
 *  with no separator, or none at all, gives "". */
export function parentDir(p: string | null): string {
  if (!p) return "";
  const s = p.replace(/[\\/]+$/, "");
  const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  if (i < 0) return "";
  if (i === 0) return s[0];
  if (i === 2 && /^[A-Za-z]:/.test(s)) return s.slice(0, 3);
  return s.slice(0, i);
}

// The last known global mouse position (capture-phase, so it updates before any
// React handler sees the same event). Seeds pointerMoved() baselines so an
// overlay MOUNTING under a stationary cursor can compare its first synthetic
// hover event against where the mouse already was.
let lastMouseX = -1;
let lastMouseY = -1;
if (typeof document !== "undefined") {
  document.addEventListener(
    "mousemove",
    (e) => {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    },
    { capture: true, passive: true },
  );
}

/**
 * A guard that tells REAL pointer movement apart from the synthetic hover
 * events the browser re-dispatches under a STATIONARY cursor — after a
 * programmatic scroll (keyboard nav shifts rows under the pointer) or when an
 * overlay mounts beneath a parked cursor. Acting on those would steal the
 * selection from the keyboard (or clobber an overlay's deliberate initial
 * selection, e.g. the theme picker's open-on-current-theme). Returns true only
 * when the coordinates actually changed; the baseline starts at the last known
 * global mouse position so the mount-time synthetic event is ignored too.
 */
export function pointerMoved(): (e: { clientX: number; clientY: number }) => boolean {
  let x = lastMouseX;
  let y = lastMouseY;
  return (e) => {
    if (e.clientX === x && e.clientY === y) return false;
    x = e.clientX;
    y = e.clientY;
    return true;
  };
}

/**
 * Scroll `container` the minimum amount to bring its `index`-th child into view.
 *
 * Measured with rects, deliberately: `offsetTop` is relative to the nearest
 * POSITIONED ancestor, which for every one of these lists is some outer scrim or
 * panel — not the scroll container. Comparing that against `scrollTop` left a
 * constant offset baked in, so scrolling back up never fired and scrolling down
 * overshot. Rects are in the same viewport space for both nodes, so their
 * difference is exactly the amount to scroll no matter where the offsetParent is.
 */
export function scrollRowIntoView(container: HTMLElement | null, index: number): void {
  const el = container?.children[index] as HTMLElement | undefined;
  if (!container || !el) return;
  const box = container.getBoundingClientRect();
  const row = el.getBoundingClientRect();
  // clientTop/clientHeight step past the border to the padding box — the region
  // that actually scrolls — so a row tucked under a 1px border still counts as
  // out of view.
  const top = box.top + container.clientTop;
  const bottom = top + container.clientHeight;
  if (row.top < top) container.scrollTop -= top - row.top;
  else if (row.bottom > bottom) container.scrollTop += row.bottom - bottom;
}

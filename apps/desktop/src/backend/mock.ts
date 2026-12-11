// In-memory backend for browser dev and the landing demo (no Tauri). Seeded
// from the sample notebook; search mirrors the Rust behaviour closely enough for
// the demo. Config/last-notebook persist to localStorage.
import { NOTES } from "../data";
import { slugifyTitle, stemMatchesSlug } from "../links";
import { frontmatterEndLine } from "../markdown";
import type { Config } from "../settings";
import {
  type Backend,
  type ContentHit,
  type DeleteOptions,
  type FileHit,
  type GrepMode,
  type NoteDoc,
  type NoteMeta,
  type NotebookRef,
  TrashUnavailableError,
} from "./types";

interface Rec {
  meta: NoteMeta;
  body: string;
}
type FrecencyMap = Map<string, { s: number; t: number }>;
interface Notebook {
  recs: Map<string, Rec>;
  frecency: FrecencyMap;
  /** Folders are first-class (empties included), mirroring the Rust scan. */
  folders: Set<string>;
  lastOpened: number;
}
/** `updated` is the seed's relative age ("2h ago", "yesterday"), as data.ts writes it. */
type Seed = { path: string; title: string; body: string; tag?: string; updated?: string };

const MINUTE = 60_000;
const AGE_UNIT: Record<string, number> = {
  m: MINUTE,
  h: 60 * MINUTE,
  d: 24 * 60 * MINUTE,
  w: 7 * 24 * 60 * MINUTE,
};

/** A seed's age in ms ("just now" → 0, "3d ago" → 3 days). Null when the
 *  text isn't one of those shapes. */
export function seedAge(updated: string | undefined): number | null {
  if (updated === undefined) return null;
  const t = updated.trim().toLowerCase();
  if (t === "just now") return 0;
  if (t === "yesterday") return AGE_UNIT.d;
  const m = /^(\d+)\s*([mhdw]) ago$/.exec(t);
  return m ? Number(m[1]) * AGE_UNIT[m[2]] : null;
}

/** "a/b/c" → ["a", "a/b", "a/b/c"]; "" → []. */
function dirPrefixes(dir: string): string[] {
  if (!dir) return [];
  const parts = dir.split("/");
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** Mirror Rust `sanitize_folder`: one safe path segment, or null. */
function sanitizeSegment(name: string): string | null {
  const cleaned = name.replace(/[/\\:*?"<>|]/g, "").replace(/^[.\s]+|[.\s]+$/g, "");
  return cleaned || null;
}

function seedFolders(notes: Seed[], extra: string[] = []): Set<string> {
  const dirs = new Set<string>(extra);
  for (const n of notes) {
    for (const p of dirPrefixes(n.path.slice(0, Math.max(0, n.path.lastIndexOf("/"))))) {
      dirs.add(p);
    }
  }
  return dirs;
}

function seedRecs(notes: Seed[], baseTime: number): Map<string, Rec> {
  const m = new Map<string, Rec>();
  notes.forEach((n, i) => {
    m.set(n.path, {
      meta: {
        id: n.path,
        path: n.path,
        title: n.title,
        tags: n.tag ? [n.tag] : [],
        created: null,
        // The seed's own age when it has one (so the sidebar's "3d ago"
        // matches the demo copy), else one hour per position. Minus `i` ms so
        // two seeds of the same age keep their array order.
        updated: baseTime - (seedAge(n.updated) ?? i * 3_600_000) - i,
        pinned: false,
      },
      body: n.body,
    });
  });
  return m;
}

// A second demo notebook so the switcher (and switching) are exercisable in
// browser dev, the landing demo, and e2e. `/demo-notebook` stays the default that
// the boot flow + e2e open; it seeds from the shared NOTES.
const JOURNAL: Seed[] = [
  {
    path: "monday.md",
    title: "Monday",
    body: "# Monday\n\nStand-up notes and the week ahead.\n",
    tag: "log",
  },
  {
    path: "ideas.md",
    title: "Ideas",
    body: "# Ideas\n\n- a calmer inbox\n- revisit Monday's notes\n",
    tag: "log",
  },
];

// A notebook big enough to cross the sidebar's virtualization threshold, so
// e2e can drive the windowed list. Seeded only when something opens it (it is
// not in the recents list), so the switcher and the demo never show it.
const LARGE = "/demo-large";
function largeSeeds(): Seed[] {
  const out: Seed[] = [];
  for (let i = 1; i <= 150; i++) {
    const n = String(i).padStart(3, "0");
    const dir = i <= 10 ? "batch/" : "";
    out.push({ path: `${dir}note-${n}.md`, title: `Note ${n}`, body: `# Note ${n}\n\nFiller.\n` });
  }
  return out;
}

const DEMO = "/demo-notebook";

/** The landing page's demo iframe loads the app with `?embed`. There a first
 *  visit opens the seeded notebook directly, with no onboarding or picker. */
const isEmbedDemo = (): boolean =>
  typeof location !== "undefined" && new URLSearchParams(location.search).has("embed");
const NOW0 = Date.now();
const demoNb: Notebook = {
  recs: seedRecs(NOTES, NOW0),
  frecency: new Map(),
  // The seeded empty "archive" folder keeps empty-group rendering + drop
  // targets exercisable in browser dev / the landing demo / e2e.
  folders: seedFolders(NOTES, ["archive"]),
  lastOpened: NOW0,
};
const notebooks = new Map<string, Notebook>([
  [DEMO, demoNb],
  [
    "/demo-journal",
    {
      recs: seedRecs(JOURNAL, NOW0),
      frecency: new Map(),
      folders: seedFolders(JOURNAL),
      lastOpened: NOW0 - 3 * 86_400_000,
    },
  ],
]);

// `current` names the open notebook; `recs`/`frecency`/`folders` are REBOUND
// (not copied) to its maps when it switches, so every helper below reads the
// live notebook through these bindings — mirroring the Rust
// `NotebookState::load` swap.
let current = DEMO;
let recs = demoNb.recs;
let frecency = demoNb.frecency;
let folders = demoNb.folders;

// MRU order of notebook paths (front = most recent), mirroring the tauri store's
// `notebooks` array. `lastOpened` is display-only, so equal timestamps never
// reorder — the array is authoritative (a timestamp sort would tie in the demo).
const mru: string[] = [DEMO, "/demo-journal"];
function bump(path: string): void {
  const i = mru.indexOf(path);
  if (i >= 0) mru.splice(i, 1);
  mru.unshift(path);
}

const LS = (k: string) => `noteside:${k}`;

/** What the mock "moved to the trash", oldest first: note paths, and folder
 *  dirs with a trailing slash. The demo has no real trash to restore from. */
export const mockTrashed: string[] = [];

/** e2e hook: localStorage `noteside:mock-trash-fails` = "1" makes every trash
 *  move fail the way an unsupported volume does, so the permanent-delete
 *  fallback can be driven without a real one. */
function trashFails(): boolean {
  try {
    return localStorage.getItem(LS("mock-trash-fails")) === "1";
  } catch {
    return false;
  }
}

/** The trash half of a mock delete. Throws (having removed nothing) when the
 *  trash is "unavailable"; a permanent delete skips it. */
function toTrash(item: string, opts: DeleteOptions | undefined): void {
  if (opts?.permanent) return;
  if (trashFails()) throw new TrashUnavailableError("this location has no trash");
  mockTrashed.push(item);
}

function notebookName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

// Frecency (mirrors the Rust store): exponential decay with a 7-day half-life;
// each open adds 1 to the decayed score. In-memory only — the demo is ephemeral.
const HALF_LIFE_MS = 7 * 24 * 3_600_000;

function decayed(e: { s: number; t: number }, now: number): number {
  return e.s * Math.pow(0.5, (now - e.t) / HALF_LIFE_MS);
}
function frecencyOf(path: string, now: number): number {
  const e = frecency.get(path);
  return e ? decayed(e, now) : 0;
}

function metas(): NoteMeta[] {
  return [...recs.values()]
    .map((r) => r.meta)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated);
}

/** Byte offset where the body starts, past a leading `---` frontmatter block
 *  (0 when there is none). The RULE lives in markdown.ts (`frontmatterEndLine`,
 *  the editor's mirror of Rust `split_frontmatter`) — this only turns its
 *  closing-line index back into an offset, so the mock can't drift from the
 *  editor on what counts as frontmatter. CRLF: lines are compared without `\r`. */
function bodyStart(text: string): number {
  const raw = text.split("\n");
  const end = frontmatterEndLine(raw.length, (i) => raw[i].replace(/\r$/, ""));
  if (end < 0) return 0;
  let offset = 0;
  for (let i = 0; i <= end; i++) offset += raw[i].length + 1; // +1 = the "\n"
  return Math.min(offset, text.length);
}

function titleFromBody(text: string): string | null {
  // Mirror parse_meta's title precedence: an explicit frontmatter `title:` is
  // authoritative (last one wins; an empty value falls through), then the first
  // non-blank body line sans `#`s.
  const start = bodyStart(text);
  if (start > 0) {
    let fmTitle: string | null = null;
    for (const raw of text.slice(0, start).split("\n")) {
      const line = raw.trim();
      if (line.startsWith("title:")) {
        fmTitle = line
          .slice("title:".length)
          .trim()
          .replace(/^["']+|["']+$/g, "");
      }
    }
    if (fmTitle) return fmTitle;
  }
  for (const raw of text.slice(start).split("\n")) {
    const t = raw
      .trim()
      .replace(/^#+\s*/, "")
      .trim();
    if (t) return t;
  }
  return null;
}

/** Mirror of Rust `filename_title`: the stem with -/_ opened to spaces —
 *  the title of last resort for a note with no frontmatter title or heading. */
function filenameTitle(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const stem = name.replace(/\.md$/, "");
  const s = stem.replace(/[-_]/g, " ");
  return s.trim() === "" ? "Untitled" : s;
}

/** Mirror of Rust `notebook::set_pinned`: pinning writes a frontmatter
 *  `pinned: true` (opening a block if needed), unpinning removes the key and any
 *  block it emptied — so pin→unpin restores the original text exactly. */
export function setPinnedBody(text: string, pinned: boolean): string {
  const start = bodyStart(text);
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  if (start === 0) {
    return pinned ? `---${nl}pinned: true${nl}---${nl}${text}` : text;
  }
  const header = text.slice(0, start);
  const lines = header.split(/(?<=\n)/); // keep terminators
  const idx = lines.findIndex((l) =>
    l
      .replace(/\r?\n$/, "")
      .trimStart()
      .startsWith("pinned:"),
  );
  if (idx < 0) {
    if (!pinned) return text;
    return lines[0] + `pinned: true${nl}` + lines.slice(1).join("") + text.slice(start);
  }
  if (pinned) {
    const content = lines[idx].replace(/\r?\n$/, "");
    const indent = content.slice(0, content.length - content.trimStart().length);
    lines[idx] = `${indent}pinned: true${lines[idx].slice(content.length)}`;
    return lines.join("") + text.slice(start);
  }
  const stripped = lines.slice(0, idx).join("") + lines.slice(idx + 1).join("") + text.slice(start);
  // The key was the block's only content — drop the empty `---\n---\n` husk.
  // Take the lines strictly between the fences: the closing `---` may be the
  // file's last line with no newline after it, so the split may not end in "".
  const reStart = bodyStart(stripped);
  const headerLines = reStart ? stripped.slice(0, reStart).split(/\r?\n/) : [];
  if (headerLines.at(-1) === "") headerLines.pop(); // header ended with a newline
  const inner = reStart ? headerLines.slice(1, -1).join("") : "x";
  return inner.trim() === "" ? stripped.slice(reStart) : stripped;
}

/** Replace the first non-blank line's `# heading` with `newTitle`, or null when
 *  the text doesn't open with a heading (mirrors Rust retitle_leading_heading). */
function retitleLeadingHeading(text: string, newTitle: string): string | null {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === "") continue;
    const hashes = lines[i].match(/^\s*(#+)/);
    if (!hashes) return null; // first non-blank line isn't a heading
    lines[i] = `${hashes[1]} ${newTitle}`;
    return lines.join("\n");
  }
  return null;
}

/** Rewrite the body so titleFromBody derives `newTitle` (mirrors Rust set_title
 *  INCLUDING frontmatter — retitling a pinned note must edit past its `---`
 *  block, never prepend a heading above it): an explicit frontmatter `title:` is
 *  replaced in place; else the body's leading heading is retitled; else, with
 *  frontmatter but no title anywhere, `title:` is inserted after the opening
 *  `---`; with no frontmatter, replace/prepend a `# heading`. */
function setTitle(body: string, newTitle: string): string {
  const start = bodyStart(body);
  if (start > 0) {
    const header = body.slice(0, start);
    const rest = body.slice(start);
    const lines = header.split(/(?<=\n)/); // keep terminators
    const idx = lines.findIndex((l) =>
      l
        .replace(/\r?\n$/, "")
        .trimStart()
        .startsWith("title:"),
    );
    if (idx >= 0) {
      const content = lines[idx].replace(/\r?\n$/, "");
      const indent = content.slice(0, content.length - content.trimStart().length);
      lines[idx] = `${indent}title: ${newTitle}${lines[idx].slice(content.length)}`;
      return lines.join("") + rest;
    }
    const retitled = retitleLeadingHeading(rest, newTitle);
    if (retitled !== null) return header + retitled;
    const nl = header.includes("\r\n") ? "\r\n" : "\n";
    return lines[0] + `title: ${newTitle}${nl}` + lines.slice(1).join("") + rest;
  }
  const retitled = retitleLeadingHeading(body, newTitle);
  if (retitled !== null) return retitled;
  return `# ${newTitle}\n\n${body}`;
}

/** First free `<dir><slug>.md` / `<dir><slug>-N.md` key (mirrors unique_note_path). */
function uniquePath(dir: string, slug: string): string {
  let path = `${dir}${slug}.md`;
  let n = 2;
  while (recs.has(path)) path = `${dir}${slug}-${n++}.md`;
  return path;
}

function base(r: Rec): Omit<FileHit, "score" | "positions" | "titlePositions"> {
  return {
    id: r.meta.id,
    path: r.meta.path,
    title: r.meta.title,
    tags: r.meta.tags,
    pinned: r.meta.pinned,
  };
}

function subseq(hay: string, needle: string): { score: number; positions: number[] } | null {
  let qi = 0,
    score = 0,
    prev = -2;
  const positions: number[] = [];
  for (let i = 0; i < hay.length && qi < needle.length; i++) {
    if (hay[i] === needle[qi]) {
      positions.push(i);
      score += i === prev + 1 ? 8 : 4;
      if (i === 0 || /[/\s_\-.]/.test(hay[i - 1])) score += 6;
      prev = i;
      qi++;
    }
  }
  return qi === needle.length ? { score: score - hay.length * 0.05, positions } : null;
}

function fileSearch(query: string): FileHit[] {
  const q = query.trim().toLowerCase();
  const all = [...recs.values()];
  const now = Date.now();
  if (!q) {
    // Recents: frecency ranks opened notes MRU-style; never-opened notes score 0
    // and keep the plain (pinned, updated) order among themselves.
    return all
      .sort(
        (a, b) =>
          Number(b.meta.pinned) - Number(a.meta.pinned) ||
          frecencyOf(b.meta.path, now) - frecencyOf(a.meta.path, now) ||
          b.meta.updated - a.meta.updated,
      )
      .map((r) => ({ ...base(r), score: 0, positions: [], titlePositions: [] }));
  }
  const scored: { h: FileHit; s: number }[] = [];
  for (const r of all) {
    const pathMatch = subseq(r.meta.path.toLowerCase(), q);
    const titleMatch = subseq(r.meta.title.toLowerCase(), q);
    if (!pathMatch && !titleMatch) continue;
    const pathScore = pathMatch?.score ?? 0;
    const titleScore = titleMatch ? titleMatch.score + 16 : 0;
    const score = Math.max(pathScore, titleScore);
    // Bounded frecency nudge (≤ +15%): text relevance stays dominant; frecency
    // breaks near-ties toward often-opened notes.
    const f = frecencyOf(r.meta.path, now);
    const boosted = score * (1 + 0.15 * (f / (f + 3)));
    scored.push({
      h: {
        ...base(r),
        score,
        positions: pathMatch?.positions ?? [],
        titlePositions: titleMatch?.positions ?? [],
      },
      s: boosted,
    });
  }
  scored.sort((a, b) => b.s - a.s);
  return scored.map((x) => x.h);
}

function contentSearch(query: string, mode: GrepMode): ContentHit[] {
  const needle = query.trim();
  if (!needle) return [];
  const smart = /[A-Z]/.test(needle);
  let re: RegExp | null = null;
  // An invalid pattern throws (SyntaxError), as the Rust search_content
  // rejects with the regex error, so the finder shows the same message either way.
  if (mode === "regex") re = new RegExp(needle, smart ? "g" : "gi");
  const lc = needle.toLowerCase();
  const out: ContentHit[] = [];
  for (const r of recs.values()) {
    const lines = r.body.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const ranges: [number, number][] = [];
      if (mode === "regex" && re) {
        re.lastIndex = 0;
        let mm: RegExpExecArray | null;
        while ((mm = re.exec(line)) && mm[0]) {
          ranges.push([mm.index, mm.index + mm[0].length]);
          if (re.lastIndex === mm.index) re.lastIndex++;
        }
      } else if (mode === "fuzzy") {
        const m = subseq(line.toLowerCase(), lc);
        if (m) for (const p of m.positions) ranges.push([p, p + 1]);
      } else {
        const hay = smart ? line : line.toLowerCase();
        const nee = smart ? needle : lc;
        let idx = hay.indexOf(nee);
        while (idx >= 0) {
          ranges.push([idx, idx + nee.length]);
          idx = hay.indexOf(nee, idx + nee.length);
        }
      }
      if (ranges.length) {
        out.push({
          id: r.meta.id,
          path: r.meta.path,
          title: r.meta.title,
          lineNumber: i + 1,
          line,
          ranges,
        });
        if (out.length >= 200) return out;
      }
    }
  }
  return out;
}

export const mockBackend: Backend = {
  live: false,
  async pickNotebook() {
    return "/demo-notebook";
  },
  async openNotebook(path) {
    let nb = notebooks.get(path);
    if (!nb) {
      const seeds = path === LARGE ? largeSeeds() : [];
      nb = {
        recs: seedRecs(seeds, Date.now()),
        frecency: new Map(),
        folders: seedFolders(seeds),
        lastOpened: Date.now(),
      };
      notebooks.set(path, nb);
    }
    current = path;
    recs = nb.recs;
    frecency = nb.frecency;
    folders = nb.folders;
    nb.lastOpened = Date.now();
    bump(path);
    return metas();
  },
  async currentNotebook() {
    return current;
  },
  async listNotebooks() {
    const out: NotebookRef[] = [];
    for (const path of mru) {
      const nb = notebooks.get(path);
      if (nb) out.push({ path, name: notebookName(path), lastOpened: nb.lastOpened });
    }
    return out;
  },
  async rememberNotebook(path) {
    const nb = notebooks.get(path);
    if (nb) nb.lastOpened = Date.now();
    else {
      notebooks.set(path, {
        recs: new Map(),
        frecency: new Map(),
        folders: new Set(),
        lastOpened: Date.now(),
      });
    }
    bump(path);
  },
  async removeRecentNotebook(path) {
    if (path === current) return;
    notebooks.delete(path);
    const i = mru.indexOf(path);
    if (i >= 0) mru.splice(i, 1);
  },
  async createNotebook(parent, name) {
    // Mirror the Rust sanitizer's shape (one path segment, no separators/reserved
    // chars, no edge dots). Control chars are irrelevant for demo names, so unlike
    // Rust we don't strip them — keeps this free of a control-char regex.
    const folder = name
      .replace(/[/\\:*?"<>|]/g, "")
      .replace(/^\.+|\.+$/g, "")
      .trim();
    const seg = folder || "untitled";
    return !parent || parent === "/" ? `/${seg}` : `${parent.replace(/\/+$/, "")}/${seg}`;
    // The empty notebook itself is materialized lazily by openNotebook.
  },
  async listNotes() {
    return metas();
  },
  async readNote(path): Promise<NoteDoc> {
    const r = recs.get(path);
    if (!r) throw new Error(`no such note: ${path}`);
    return { ...r.meta, body: r.body };
  },
  async previewNote(path): Promise<NoteDoc> {
    const r = recs.get(path);
    if (!r) throw new Error(`no such note: ${path}`);
    return { ...r.meta, body: r.body };
  },
  async saveNote(path, body) {
    const existing = recs.get(path);
    // Same last-resort as Rust parse_meta: the filename STEM, never the full
    // path (a headingless nested note titles as "x", not "journal/x.md").
    const title = titleFromBody(body) ?? filenameTitle(path);
    const meta: NoteMeta = existing
      ? { ...existing.meta, title, updated: Date.now() }
      : { id: path, path, title, tags: [], created: null, updated: Date.now(), pinned: false };
    recs.set(path, { meta, body });
    return meta;
  },
  async renameNote(path) {
    const r = recs.get(path);
    if (!r) throw new Error(`no such note: ${path}`);
    const title = titleFromBody(r.body);
    if (!title) return r.meta; // no heading → the filename is the identity
    const slug = slugifyTitle(title);
    // Mirror the Rust command: compare the FILENAME stem (directory stripped) and
    // rename within the note's own directory — nested notes are never hoisted out.
    const dirEnd = path.lastIndexOf("/") + 1;
    const dir = path.slice(0, dirEnd);
    const stem = path.slice(dirEnd).replace(/\.md$/, "");
    if (stemMatchesSlug(stem, slug)) {
      // Filename already matches — still surface the freshly derived title (parity
      // with rename_note, which re-parses even on a no-op).
      if (r.meta.title === title) return r.meta;
      const meta: NoteMeta = { ...r.meta, title };
      recs.set(path, { meta, body: r.body });
      return meta;
    }
    const newPath = uniquePath(dir, slug);
    const meta: NoteMeta = { ...r.meta, id: newPath, path: newPath, title, updated: Date.now() };
    recs.delete(path);
    recs.set(newPath, { meta, body: r.body });
    const f = frecency.get(path);
    if (f) {
      frecency.delete(path);
      frecency.set(newPath, f);
    }
    return meta;
  },
  async createNote(title, dir) {
    const display = (title ?? "").trim() || "Untitled";
    const path = uniquePath(dir ? `${dir}/` : "", slugifyTitle(display));
    const body = `# ${display}\n\n`;
    const meta: NoteMeta = {
      id: path,
      path,
      title: display,
      tags: [],
      created: null,
      updated: Date.now(),
      pinned: false,
    };
    recs.set(path, { meta, body });
    if (dir) for (const p of dirPrefixes(dir)) folders.add(p);
    return meta;
  },
  async listFolders() {
    return [...folders].sort();
  },
  async moveNote(path, dir) {
    const r = recs.get(path);
    if (!r) throw new Error(`no such note: ${path}`);
    const dirEnd = path.lastIndexOf("/") + 1;
    const currentDir = dirEnd > 0 ? path.slice(0, dirEnd - 1) : "";
    // Same-folder move is a byte-free no-op: `updated` must not move (it is
    // the sidebar's sort key) — the Rust command short-circuits identically.
    if (currentDir === dir) return r.meta;
    const stem = path.slice(dirEnd).replace(/\.md$/, "");
    // A move preserves the filename STEM (it is a location change, not a
    // rename) and keeps `updated` (the hard-link move preserves mtime).
    const newPath = uniquePath(dir ? `${dir}/` : "", stem);
    const meta: NoteMeta = { ...r.meta, id: newPath, path: newPath };
    recs.delete(path);
    recs.set(newPath, { meta, body: r.body });
    const f = frecency.get(path);
    if (f) {
      frecency.delete(path);
      frecency.set(newPath, f);
    }
    for (const p of dirPrefixes(dir)) folders.add(p);
    return meta;
  },
  async createFolder(dir) {
    const segments = dir
      .split("/")
      .filter((s) => s.trim())
      .map((s) => {
        const seg = sanitizeSegment(s);
        if (!seg) throw new Error("folder name is empty");
        if (seg.endsWith(".md")) throw new Error("folder name is not allowed");
        return seg;
      });
    if (!segments.length) throw new Error("folder name is empty");
    const rel = segments.join("/");
    for (const p of dirPrefixes(rel)) folders.add(p);
    return rel;
  },
  async renameFolder(dir, name) {
    const seg = sanitizeSegment(name);
    if (!seg) throw new Error("folder name is empty");
    if (seg.endsWith(".md")) throw new Error("folder name is not allowed");
    const i = dir.lastIndexOf("/");
    const newDir = i >= 0 ? `${dir.slice(0, i)}/${seg}` : seg;
    if (newDir === dir) return dir;
    // The mock's folder set is exact-spelling (a case-sensitive filesystem),
    // so an existing target is occupied whatever its casing — Rust decides the
    // same question by directory identity, never by comparing spellings.
    if (folders.has(newDir)) {
      throw new Error("something with that name already exists");
    }
    const prefix = `${dir}/`;
    for (const f of [...folders]) {
      const nf = f === dir ? newDir : f.startsWith(prefix) ? newDir + f.slice(dir.length) : f;
      if (nf !== f) {
        folders.delete(f);
        folders.add(nf);
      }
    }
    for (const [p, r] of [...recs]) {
      if (!p.startsWith(prefix)) continue;
      const np = newDir + p.slice(dir.length);
      recs.delete(p);
      recs.set(np, { meta: { ...r.meta, id: np, path: np }, body: r.body });
      const f = frecency.get(p);
      if (f) {
        frecency.delete(p);
        frecency.set(np, f);
      }
    }
    return newDir;
  },
  async folderContents(dir) {
    const prefix = `${dir}/`;
    let notes = 0;
    for (const p of recs.keys()) if (p.startsWith(prefix)) notes++;
    let dirs = 0;
    for (const f of folders) if (f.startsWith(prefix)) dirs++;
    // The in-memory demo holds only notes — no attachments to count.
    return { notes, otherFiles: 0, dirs };
  },
  async deleteFolder(dir, opts) {
    const prefix = `${dir}/`;
    // Already gone: idempotent success, like Rust (never a trash prompt).
    const exists = folders.has(dir) || [...recs.keys()].some((p) => p.startsWith(prefix));
    if (exists) toTrash(prefix, opts);
    folders.delete(dir);
    for (const f of [...folders]) if (f.startsWith(prefix)) folders.delete(f);
    for (const p of [...recs.keys()]) {
      if (p.startsWith(prefix)) {
        recs.delete(p);
        frecency.delete(p);
      }
    }
  },
  async duplicateNote(path) {
    const r = recs.get(path);
    if (!r) throw new Error(`no such note: ${path}`);
    const newTitle = `${r.meta.title} copy`;
    const body = setTitle(r.body, newTitle);
    const dirEnd = path.lastIndexOf("/") + 1;
    const newPath = uniquePath(path.slice(0, dirEnd), slugifyTitle(newTitle));
    const meta: NoteMeta = {
      id: newPath,
      path: newPath,
      title: newTitle,
      tags: [...r.meta.tags],
      created: null,
      updated: Date.now(),
      // Rust re-parses the copied body, whose frontmatter keeps `pinned: true` —
      // duplicating a pinned note yields a pinned copy in both backends.
      pinned: r.meta.pinned,
    };
    recs.set(newPath, { meta, body });
    return meta;
  },
  async retitleNote(path, title) {
    const r = recs.get(path);
    if (!r) throw new Error(`no such note: ${path}`);
    const newTitle = title.trim();
    if (!newTitle) throw new Error("a note title can't be empty");
    const body = setTitle(r.body, newTitle);
    const slug = slugifyTitle(newTitle);
    const dirEnd = path.lastIndexOf("/") + 1;
    const stem = path.slice(dirEnd).replace(/\.md$/, "");
    if (stemMatchesSlug(stem, slug)) {
      // Rust rewrites the file (bumping mtime → updated), so mirror that here or
      // the two adapters disagree on sidebar order after a same-slug retitle.
      const meta: NoteMeta = { ...r.meta, title: newTitle, updated: Date.now() };
      recs.set(path, { meta, body });
      return meta;
    }
    const newPath = uniquePath(path.slice(0, dirEnd), slug);
    const meta: NoteMeta = {
      ...r.meta,
      id: newPath,
      path: newPath,
      title: newTitle,
      updated: Date.now(),
    };
    recs.delete(path);
    recs.set(newPath, { meta, body });
    const f = frecency.get(path);
    if (f) {
      frecency.delete(path);
      frecency.set(newPath, f);
    }
    return meta;
  },
  async revealNote() {
    // No OS file manager in the browser demo — a no-op (native only).
  },
  async setPinned(path, pinned) {
    const r = recs.get(path);
    if (!r) throw new Error(`no such note: ${path}`);
    const body = setPinnedBody(r.body, pinned);
    // Already in the requested state — Rust skips the write, so `updated` must
    // not move here either (it is the sidebar's sort key).
    if (body === r.body) return r.meta;
    // The title is deliberately carried over, not re-derived: the block set_pinned
    // writes never contains a `title:` key, so Rust's parse_meta still falls
    // through to the same heading. Only mtime (→ updated) moves.
    const meta: NoteMeta = { ...r.meta, pinned, updated: Date.now() };
    recs.set(path, { meta, body });
    return meta;
  },
  async deleteNote(path, opts) {
    if (recs.has(path)) toTrash(path, opts);
    recs.delete(path);
    frecency.delete(path);
  },
  async recordOpen(path) {
    const now = Date.now();
    const e = frecency.get(path);
    frecency.set(path, { s: (e ? decayed(e, now) : 0) + 1, t: now });
  },
  async searchFiles(query) {
    return fileSearch(query);
  },
  async searchContent(query, mode) {
    return contentSearch(query, mode);
  },
  async getConfig() {
    try {
      const v = localStorage.getItem(LS("config"));
      if (v) return JSON.parse(v) as Partial<Config>;
    } catch {
      /* fall through */
    }
    // The landing demo opens straight into the seeded notebook: an empty
    // stored config (not null) skips the vim/plain-keyboard choice and keeps
    // the defaults, so a visitor sees plain-keyboard mode.
    return isEmbedDemo() ? {} : null;
  },
  async setConfig(cfg) {
    try {
      localStorage.setItem(LS("config"), JSON.stringify(cfg));
    } catch {
      /* ignore */
    }
  },
  async getLastNotebook() {
    try {
      const v = localStorage.getItem(LS("lastNotebook"));
      if (v) return v;
    } catch {
      /* fall through */
    }
    // The landing demo skips the notebook picker too (see getConfig).
    return isEmbedDemo() ? DEMO : null;
  },
  async setLastNotebook(path) {
    try {
      localStorage.setItem(LS("lastNotebook"), path);
    } catch {
      /* ignore */
    }
  },
  async watchNotebook() {
    return () => {};
  },
  async watchDegraded() {
    return () => {};
  },
};

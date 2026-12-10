import { describe, expect, it } from "vitest";
import type { NoteMeta } from "./backend/types";
import {
  adjacentSurvivor,
  allDirs,
  buildSidebarRows,
  folderDeleteSummary,
  initialCursor,
  insertMeta,
  metaOrder,
  noteDir,
  recoverCursor,
  relTime,
  rewritePrefix,
  rowIndexOf,
  rowLabel,
  sameMetaList,
  sidebarRowDomId,
  sidebarRowKey,
  stepRow,
  stepVisibleNote,
  treeKey,
  typeAheadMatch,
  visibleNoteIds,
} from "./note-groups";

function meta(path: string, opts: { updated?: number; pinned?: boolean } = {}): NoteMeta {
  return {
    id: path,
    path,
    title: path,
    tags: [],
    created: null,
    updated: opts.updated ?? 0,
    pinned: opts.pinned ?? false,
  };
}

/** The backend sort (pinned desc, updated desc) the rows derivation assumes —
 *  the same comparator App feeds every local list patch. */
function sorted(notes: NoteMeta[]): NoteMeta[] {
  return [...notes].sort(metaOrder);
}

describe("metaOrder / insertMeta", () => {
  it("floats pinned above unpinned regardless of updated", () => {
    const stale = meta("pinned.md", { updated: 1, pinned: true });
    const fresh = meta("loose.md", { updated: 999 });
    expect(sorted([fresh, stale]).map((n) => n.id)).toEqual(["pinned.md", "loose.md"]);
  });

  it("orders newer updated first within the same pin state", () => {
    const old = meta("old.md", { updated: 10 });
    const now = meta("new.md", { updated: 20 });
    expect(sorted([old, now]).map((n) => n.id)).toEqual(["new.md", "old.md"]);
    const pOld = meta("p-old.md", { updated: 10, pinned: true });
    const pNew = meta("p-new.md", { updated: 20, pinned: true });
    expect(sorted([pOld, pNew]).map((n) => n.id)).toEqual(["p-new.md", "p-old.md"]);
  });

  it("insertMeta returns a new array, sorted, leaving the input untouched", () => {
    const list = [meta("a.md", { updated: 20 }), meta("b.md", { updated: 5 })];
    const out = insertMeta(list, meta("c.md", { updated: 10 }));
    expect(out).not.toBe(list);
    expect(list.map((n) => n.id)).toEqual(["a.md", "b.md"]); // input unmutated
    expect(out.map((n) => n.id)).toEqual(["a.md", "c.md", "b.md"]);
  });

  it("insertMeta re-slots a note whose updated bumped since the last sort", () => {
    // An autosave patches a meta in place without re-sorting, so the list handed
    // in can be out of order — the whole-list re-sort is what fixes that.
    const list = [meta("a.md", { updated: 20 }), meta("stale.md", { updated: 99 })];
    const out = insertMeta(list, meta("new.md", { updated: 30 }));
    expect(out.map((n) => n.id)).toEqual(["stale.md", "new.md", "a.md"]);
  });
});

describe("sameMetaList", () => {
  const base = () => [meta("a.md", { updated: 5 }), meta("b.md", { updated: 1 })];

  it("is true for equal lists and false for a different length", () => {
    expect(sameMetaList(base(), base())).toBe(true);
    expect(sameMetaList(base(), base().slice(0, 1))).toBe(false);
  });

  it("is false when a rendered field changed", () => {
    const changed = (mutate: (m: NoteMeta) => void) => {
      const b = base();
      mutate(b[0]);
      return sameMetaList(base(), b);
    };
    expect(changed((m) => (m.id = "z.md"))).toBe(false);
    expect(changed((m) => (m.title = "other"))).toBe(false);
    expect(changed((m) => (m.updated = 6))).toBe(false);
    expect(changed((m) => (m.pinned = true))).toBe(false);
    expect(changed((m) => (m.tags = ["x"]))).toBe(false);
  });

  it("ignores a change past tags[0] — the sidebar renders only the first tag", () => {
    const a = base();
    const b = base();
    a[0].tags = ["same", "one"];
    b[0].tags = ["same", "two"];
    expect(sameMetaList(a, b)).toBe(true);
  });
});

describe("relTime", () => {
  const now = 1_000_000_000_000;
  const ago = (ms: number) => relTime(now - ms, now);
  const SEC = 1000;
  const MIN = 60 * SEC;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it("reports each unit at its rounded boundary", () => {
    expect(ago(10 * SEC)).toBe("just now");
    expect(ago(44 * SEC)).toBe("just now");
    expect(ago(45 * SEC)).toBe("1m ago"); // rounds up to a minute
    expect(ago(90 * SEC)).toBe("2m ago");
    expect(ago(59.4 * MIN)).toBe("59m ago");
    expect(ago(2 * HOUR)).toBe("2h ago");
    expect(ago(3 * DAY)).toBe("3d ago");
    expect(ago(14 * DAY)).toBe("2w ago");
    expect(ago(60 * DAY)).toBe("2mo ago");
    expect(ago(400 * DAY)).toBe("1y ago");
  });
});

describe("noteDir / allDirs", () => {
  it("derives dirs, including intermediates of nested note paths", () => {
    expect(noteDir("a.md")).toBe("");
    expect(noteDir("work/a.md")).toBe("work");
    expect(noteDir("work/sub/a.md")).toBe("work/sub");
    const dirs = allDirs([meta("work/sub/a.md")], ["archive"]);
    expect(dirs).toEqual(["archive", "work", "work/sub"]);
    // A folder entry's ancestors are completed too (a locally patched list may
    // insert just "a/b" — the backend registered "a", the union must as well).
    expect(allDirs([], ["a/b"])).toEqual(["a", "a/b"]);
  });

  it("sorts byte-wise like the Rust index ('/' before letters)", () => {
    const dirs = allDirs([meta("dir/nested.md"), meta("dir2/x.md")], []);
    expect(dirs).toEqual(["dir", "dir2"]);
  });
});

describe("buildSidebarRows", () => {
  const notes = sorted([
    meta("welcome.md", { updated: 50 }),
    meta("keymap.md", { updated: 40, pinned: true }),
    meta("journal/morning.md", { updated: 90 }),
    meta("journal/night.md", { updated: 95, pinned: true }),
    meta("work/projects/roadmap.md", { updated: 10 }),
  ]);

  it("puts the folder groups first, then a divider, then the root notes", () => {
    const rows = buildSidebarRows(notes, ["archive"], new Set());
    const shape = rows.map((r) =>
      r.kind === "note" ? r.note.path : r.kind === "folder" ? `[${r.dir}]` : "---",
    );
    expect(shape).toEqual([
      "[archive]", // an expanded empty group is just its header
      "[journal]",
      "journal/night.md", // pinned floats within its group, not to the root
      "journal/morning.md",
      "[work]", // an intermediate dir with no direct notes is an empty group
      "[work/projects]", // nested dir = ONE group with the full label
      "work/projects/roadmap.md",
      "---", // the hairline between the groups and the loose notes
      "keymap.md", // pinned floats within its section
      "welcome.md",
    ]);
  });

  it("omits the divider when there are no folders or no root notes", () => {
    const rootOnly = buildSidebarRows(
      notes.filter((n) => !n.path.includes("/")),
      [],
      new Set(),
    );
    expect(rootOnly.map((r) => r.kind)).toEqual(["note", "note"]);
    const foldersOnly = buildSidebarRows(
      notes.filter((n) => n.path.includes("/")),
      [],
      new Set(),
    );
    expect(foldersOnly.some((r) => r.kind === "divider")).toBe(false);
  });

  it("collapse hides members; an empty group is a header either way", () => {
    const rows = buildSidebarRows(notes, ["archive"], new Set(["journal", "archive"]));
    expect(rows.some((r) => r.kind === "note" && r.dir === "journal")).toBe(false);
    expect(rows.filter((r) => r.kind === "folder" && r.dir === "archive")).toHaveLength(1);
    expect(rows.find((r) => r.kind === "folder" && r.dir === "work")).toMatchObject({
      count: 0,
      collapsed: false,
    });
    const journal = rows.find((r) => r.kind === "folder" && r.dir === "journal");
    expect(journal).toMatchObject({ collapsed: true, count: 2 });
  });

  it("visibleNoteIds skips headers and collapsed members", () => {
    const rows = buildSidebarRows(notes, [], new Set(["journal"]));
    expect(visibleNoteIds(rows)).toEqual(["work/projects/roadmap.md", "keymap.md", "welcome.md"]);
  });
});

describe("stepVisibleNote", () => {
  const notes = sorted([
    meta("welcome.md", { updated: 50 }),
    meta("keymap.md", { updated: 40, pinned: true }),
    meta("journal/morning.md", { updated: 90 }),
    meta("journal/night.md", { updated: 95, pinned: true }),
    meta("work/projects/roadmap.md", { updated: 10 }),
  ]);
  // visual order: [journal] night, morning · [work] (work/projects) roadmap · --- · keymap, welcome

  it("steps through visible notes in visual order and clamps at the ends", () => {
    const rows = buildSidebarRows(notes, [], new Set());
    expect(stepVisibleNote(rows, "journal/morning.md", 1)).toBe("work/projects/roadmap.md");
    expect(stepVisibleNote(rows, "work/projects/roadmap.md", 1)).toBe("keymap.md"); // across the divider
    expect(stepVisibleNote(rows, "keymap.md", -1)).toBe("work/projects/roadmap.md");
    expect(stepVisibleNote(rows, "journal/night.md", -1)).toBeNull(); // top: nowhere to go
    expect(stepVisibleNote(rows, "welcome.md", 1)).toBeNull(); // bottom
  });

  it("skips the members of collapsed groups", () => {
    const rows = buildSidebarRows(notes, [], new Set(["work/projects"]));
    expect(stepVisibleNote(rows, "journal/morning.md", 1)).toBe("keymap.md");
    expect(stepVisibleNote(rows, "keymap.md", -1)).toBe("journal/morning.md");
  });

  it("resumes from the hidden note's group when its own group was collapsed", () => {
    const rows = buildSidebarRows(notes, [], new Set(["work/projects"]));
    // roadmap is hidden under [work/projects]: down → first note after the
    // header, up → last note before it (not a jump to the top of the list).
    expect(stepVisibleNote(rows, "work/projects/roadmap.md", 1)).toBe("keymap.md");
    expect(stepVisibleNote(rows, "work/projects/roadmap.md", -1)).toBe("journal/morning.md");
  });

  it("starts at the top with no note open, and is null on an empty list", () => {
    const rows = buildSidebarRows(notes, [], new Set());
    expect(stepVisibleNote(rows, null, 1)).toBe("journal/night.md");
    expect(stepVisibleNote(rows, "config", -1)).toBe("journal/night.md");
    expect(stepVisibleNote(buildSidebarRows([], ["archive"], new Set()), null, 1)).toBeNull();
  });
});

describe("adjacentSurvivor", () => {
  const notes = sorted([
    meta("welcome.md", { updated: 50 }),
    meta("keymap.md", { updated: 40 }),
    meta("work/a.md", { updated: 90 }),
    meta("work/b.md", { updated: 80 }),
    meta("work-old/c.md", { updated: 70 }),
    meta("work/projects/d.md", { updated: 60 }),
  ]);
  // visual order: [work] a, b · [work-old] c · [work/projects] d · --- · welcome, keymap
  const rows = buildSidebarRows(notes, [], new Set());
  const only = (id: string) => (x: string) => x === id;

  it("opens the next visible note, else the previous one", () => {
    expect(adjacentSurvivor(rows, "work/a.md", only("work/a.md"))).toBe("work/b.md");
    expect(adjacentSurvivor(rows, "keymap.md", only("keymap.md"))).toBe("welcome.md");
    expect(adjacentSurvivor(rows, "work/projects/d.md", only("work/projects/d.md"))).toBe(
      "welcome.md",
    );
  });

  it("skips every note a folder delete takes, even when they are not contiguous", () => {
    const inWork = (id: string) => id.startsWith("work/");
    // work-old survives between work and work/projects
    expect(adjacentSurvivor(rows, "work/b.md", inWork)).toBe("work-old/c.md");
    expect(adjacentSurvivor(rows, "work/projects/d.md", inWork)).toBe("welcome.md");
  });

  it("counts from the collapsed header hiding the active note", () => {
    const collapsed = buildSidebarRows(notes, [], new Set(["work"]));
    expect(adjacentSurvivor(collapsed, "work/a.md", only("work/a.md"))).toBe("work-old/c.md");
  });

  it("is null when no visible note survives", () => {
    const one = buildSidebarRows([meta("a.md")], [], new Set());
    expect(adjacentSurvivor(one, "a.md", only("a.md"))).toBeNull();
  });
});

describe("rewritePrefix", () => {
  it("rewrites the dir itself and its descendants only", () => {
    expect(rewritePrefix("work", "work", "archive")).toBe("archive");
    expect(rewritePrefix("work/a.md", "work", "archive")).toBe("archive/a.md");
    expect(rewritePrefix("work/sub/a.md", "work", "archive")).toBe("archive/sub/a.md");
    expect(rewritePrefix("worked/a.md", "work", "archive")).toBe("worked/a.md"); // prefix trap
    expect(rewritePrefix("other.md", "work", "archive")).toBe("other.md");
  });
});

describe("folderDeleteSummary", () => {
  it("names only the non-zero parts", () => {
    expect(folderDeleteSummary({ notes: 3, otherFiles: 0, dirs: 0 })).toBe("3 notes");
    expect(folderDeleteSummary({ notes: 1, otherFiles: 12, dirs: 2 })).toBe(
      "1 note, 12 other files and 2 subfolders",
    );
  });

  it("is empty for an empty folder, so the dialog can say so", () => {
    expect(folderDeleteSummary({ notes: 0, otherFiles: 0, dirs: 0 })).toBe("");
  });
});

describe("sidebar tree keys", () => {
  const notes = sorted([
    meta("welcome.md", { updated: 50 }),
    meta("keymap.md", { updated: 40, pinned: true }),
    meta("journal/morning.md", { updated: 90 }),
    meta("journal/night.md", { updated: 95, pinned: true }),
    meta("work/projects/roadmap.md", { updated: 10 }),
  ]);
  // 0 [journal] · 1 night · 2 morning · 3 [work] · 4 [work/projects] · 5 roadmap
  // · 6 divider · 7 keymap · 8 welcome
  const rows = buildSidebarRows(notes, [], new Set());
  const key = (
    k: string,
    mods: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {},
  ) => ({
    key: k,
    ...mods,
  });

  it("row keys are unique across kinds and map to valid IDREFs", () => {
    const keys = rows.map(sidebarRowKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys[0]).toBe("d:journal");
    expect(keys[1]).toBe("journal/night.md");
    expect(sidebarRowDomId("my note.md")).not.toMatch(/\s/);
    expect(rowIndexOf(rows, "keymap.md")).toBe(7);
    expect(rowIndexOf(rows, null)).toBe(-1);
  });

  it("arrows, Home, End and paging move the cursor and skip the divider", () => {
    expect(treeKey(rows, 0, key("ArrowDown"), 10)).toEqual({ kind: "cursor", index: 1 });
    expect(treeKey(rows, 5, key("ArrowDown"), 10)).toEqual({ kind: "cursor", index: 7 });
    expect(treeKey(rows, 7, key("ArrowUp"), 10)).toEqual({ kind: "cursor", index: 5 });
    expect(treeKey(rows, 8, key("ArrowDown"), 10)).toBeNull(); // clamped at the end
    expect(treeKey(rows, 0, key("ArrowUp"), 10)).toBeNull();
    expect(treeKey(rows, 4, key("Home"), 10)).toEqual({ kind: "cursor", index: 0 });
    expect(treeKey(rows, 4, key("End"), 10)).toEqual({ kind: "cursor", index: 8 });
    expect(treeKey(rows, 0, key("PageDown"), 3)).toEqual({ kind: "cursor", index: 3 });
    expect(treeKey(rows, 0, key("PageDown"), 100)).toEqual({ kind: "cursor", index: 8 });
    expect(treeKey(rows, 8, key("PageUp"), 3)).toEqual({ kind: "cursor", index: 4 });
    // No cursor yet: the first arrow lands on the first row.
    expect(treeKey(rows, -1, key("ArrowDown"), 10)).toEqual({ kind: "cursor", index: 0 });
  });

  it("right and left expand, collapse and walk between a header and its notes", () => {
    expect(treeKey(rows, 0, key("ArrowRight"), 10)).toEqual({ kind: "cursor", index: 1 });
    expect(treeKey(rows, 0, key("ArrowLeft"), 10)).toEqual({ kind: "toggle", dir: "journal" });
    expect(treeKey(rows, 2, key("ArrowLeft"), 10)).toEqual({ kind: "cursor", index: 0 });
    expect(treeKey(rows, 3, key("ArrowRight"), 10)).toBeNull(); // open, but no notes of its own
    expect(treeKey(rows, 7, key("ArrowLeft"), 10)).toBeNull(); // a root note has no header
    expect(treeKey(rows, 7, key("ArrowRight"), 10)).toBeNull();
    const folded = buildSidebarRows(notes, [], new Set(["journal"]));
    expect(treeKey(folded, 0, key("ArrowRight"), 10)).toEqual({ kind: "toggle", dir: "journal" });
    expect(treeKey(folded, 0, key("ArrowLeft"), 10)).toBeNull();
  });

  it("Enter opens and leaves, Space opens and stays, both toggle a header", () => {
    expect(treeKey(rows, 1, key("Enter"), 10)).toEqual({
      kind: "open",
      id: "journal/night.md",
      stay: false,
    });
    expect(treeKey(rows, 1, key(" "), 10)).toEqual({
      kind: "open",
      id: "journal/night.md",
      stay: true,
    });
    expect(treeKey(rows, 0, key("Enter"), 10)).toEqual({ kind: "toggle", dir: "journal" });
    expect(treeKey(rows, 0, key(" "), 10)).toEqual({ kind: "toggle", dir: "journal" });
  });

  it("F2 renames, Delete and Mod-Backspace delete, Esc leaves, chords pass through", () => {
    expect(treeKey(rows, 7, key("F2"), 10)).toEqual({ kind: "rename", row: rows[7] });
    expect(treeKey(rows, 0, key("F2"), 10)).toEqual({ kind: "rename", row: rows[0] });
    expect(treeKey(rows, 7, key("Delete"), 10)).toEqual({ kind: "delete", row: rows[7] });
    // a plain Backspace also corrects a type-ahead, so it never deletes
    expect(treeKey(rows, 0, key("Backspace"), 10)).toBeNull();
    expect(treeKey(rows, 0, key("Backspace", { metaKey: true }), 10)).toEqual({
      kind: "delete",
      row: rows[0],
    });
    expect(treeKey(rows, 0, key("Backspace", { ctrlKey: true }), 10)).toEqual({
      kind: "delete",
      row: rows[0],
    });
    expect(treeKey(rows, 7, key("Escape"), 10)).toEqual({ kind: "leave" });
    expect(treeKey(rows, 7, key("ArrowDown", { ctrlKey: true }), 10)).toBeNull();
    expect(treeKey(rows, 7, key("F10", { shiftKey: true }), 10)).toBeNull(); // the menu key
    expect(treeKey(rows, 7, key("x"), 10)).toBeNull();
    expect(treeKey([], -1, key("ArrowDown"), 10)).toBeNull();
  });

  it("type-ahead finds the next label by prefix and wraps", () => {
    expect(typeAheadMatch(rows, 0, "w")).toBe(3); // [work], after the cursor
    expect(typeAheadMatch(rows, 3, "w")).toBe(4); // the next "w": [work/projects]
    // (this fixture titles a note by its path, so roadmap reads "work/…")
    expect(typeAheadMatch(rows, 4, "w")).toBe(5);
    expect(typeAheadMatch(rows, 5, "w")).toBe(8); // welcome
    expect(typeAheadMatch(rows, 8, "w")).toBe(3); // wraps
    expect(typeAheadMatch(rows, 8, "wel")).toBe(8); // a longer query may stay put
    expect(typeAheadMatch(rows, 0, "KEY")).toBe(7);
    expect(typeAheadMatch(rows, 0, "zzz")).toBe(-1);
    expect(rowLabel(rows[6])).toBe("");
  });

  it("the first focus lands on the open note, its folded header, or the top", () => {
    expect(initialCursor(rows, "journal/morning.md")).toBe(2);
    const folded = buildSidebarRows(notes, [], new Set(["journal"]));
    expect(initialCursor(folded, "journal/morning.md")).toBe(0);
    expect(initialCursor(rows, null)).toBe(0);
    expect(initialCursor([], null)).toBe(-1);
  });

  it("a cursor whose row vanished moves to its folded header or the nearest row", () => {
    const folded = buildSidebarRows(notes, [], new Set(["journal"]));
    expect(recoverCursor(folded, "journal/morning.md", 2)).toBe(0);
    const gone = buildSidebarRows(
      notes.filter((n) => n.id !== "keymap.md"),
      [],
      new Set(),
    );
    expect(recoverCursor(gone, "keymap.md", 7)).toBe(7); // welcome took its place
    expect(recoverCursor(gone, "keymap.md", 6)).toBe(7); // never the divider
    expect(recoverCursor(gone, "keymap.md", 50)).toBe(7); // clamped to the end
    expect(recoverCursor(rows, "d:journal", 0)).toBe(0); // still there
    expect(recoverCursor([], "keymap.md", 3)).toBe(-1);
    expect(stepRow(rows, 6, 1)).toBe(7);
  });
});

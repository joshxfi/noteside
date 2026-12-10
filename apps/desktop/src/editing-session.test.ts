import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG_ID, createEditingSession, type EditingSessionDeps } from "./editing-session";
import { slugifyTitle, stemMatchesSlug } from "./links";
import type { Backend, NoteDoc, NoteMeta } from "./backend/types";

// A Map-backed fake of the consumed backend slice. Records the exact call order
// (so flush-before-switch is assertable) and lets a test mutate bodies to
// simulate an external "disk" edit. `delays` keys are note ids (read/save) or
// `rename:<id>` (renameNote); ids added to `failingSaves` make saveNote reject.
function fakeBackend(seed: Record<string, string> = {}, delays: Record<string, number> = {}) {
  const bodies = new Map<string, string>(Object.entries(seed));
  const failingSaves = new Set<string>();
  const calls: string[] = [];
  const metaOf = (id: string): NoteMeta => ({
    id,
    path: id,
    title: id.replace(/\.md$/, ""),
    tags: [],
    created: null,
    updated: 0,
    pinned: false,
  });
  const titleOf = (body: string): string | null =>
    body
      .split("\n")
      .map((l) =>
        l
          .trim()
          .replace(/^#+\s*/, "")
          .trim(),
      )
      .find(Boolean) ?? null;
  const backend: Pick<
    Backend,
    "readNote" | "saveNote" | "renameNote" | "listNotes" | "recordOpen"
  > = {
    async recordOpen(id: string): Promise<void> {
      calls.push(`open:${id}`);
    },
    async readNote(id: string): Promise<NoteDoc> {
      calls.push(`read:${id}`); // recorded at call time, before any delay (call-order stays stable)
      const d = delays[id] ?? 0;
      if (d > 0) await new Promise<void>((r) => setTimeout(r, d));
      if (!bodies.has(id)) throw new Error(`not found: ${id}`);
      return { ...metaOf(id), body: bodies.get(id) as string };
    },
    async saveNote(id: string, body: string): Promise<NoteMeta> {
      calls.push(`save:${id}`);
      const d = delays[id] ?? 0;
      if (d > 0) await new Promise<void>((r) => setTimeout(r, d));
      if (failingSaves.has(id)) throw new Error(`disk full: ${id}`);
      bodies.set(id, body);
      // Like both real backends, the returned meta carries the title re-derived
      // from the just-saved body — the session's rename pre-check reads it.
      return { ...metaOf(id), title: titleOf(body) ?? metaOf(id).title };
    },
    // Mimics the real command: slug the body's title (same shared rules as the
    // mock backend); rename the file if the filename doesn't already represent
    // it. Returns the (possibly new) meta.
    async renameNote(id: string): Promise<NoteMeta> {
      calls.push(`rename:${id}`);
      const d = delays[`rename:${id}`] ?? 0;
      if (d > 0) await new Promise<void>((r) => setTimeout(r, d));
      const title = titleOf(bodies.get(id) ?? "");
      if (!title) return metaOf(id);
      const slug = slugifyTitle(title);
      const stem = id.replace(/\.md$/, "");
      if (stemMatchesSlug(stem, slug)) return metaOf(id);
      let newId = `${slug}.md`;
      let n = 2;
      while (bodies.has(newId)) newId = `${slug}-${n++}.md`;
      bodies.set(newId, bodies.get(id) as string);
      bodies.delete(id);
      return { ...metaOf(newId), title };
    },
    async listNotes(): Promise<NoteMeta[]> {
      calls.push("list");
      return [...bodies.keys()].map(metaOf);
    },
  };
  return { backend, bodies, calls, metaOf, failingSaves };
}

function makeSession(
  seed: Record<string, string> = {},
  over: Partial<EditingSessionDeps> = {},
  delays: Record<string, number> = {},
) {
  const fb = fakeBackend(seed, delays);
  const notices: string[] = [];
  const configApplied: string[] = [];
  const savedMetas: NoteMeta[] = [];
  const renamed: { oldId: string; meta: NoteMeta }[] = [];
  const notesChanged: NoteMeta[][] = [];
  const session = createEditingSession({
    backend: fb.backend,
    autosaveMs: 800,
    notify: (m) => notices.push(m),
    onConfigApply: (t) => configApplied.push(t),
    onNoteSaved: (m) => savedMetas.push(m),
    onNoteRenamed: (oldId, m) => renamed.push({ oldId, meta: m }),
    onNotesChanged: (l) => notesChanged.push(l),
    ...over,
  });
  return { session, notices, configApplied, savedMetas, renamed, notesChanged, ...fb };
}

describe("editingSession", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts empty", () => {
    const { session } = makeSession();
    const s = session.getSnapshot();
    expect(s.status).toBe("empty");
    expect(s.activeId).toBe(null);
  });

  it("open() reads the note, becomes clean, and notifies subscribers", async () => {
    const { session } = makeSession({ "a.md": "# A\nbody" });
    let ticks = 0;
    session.subscribe(() => ticks++);
    await session.open("a.md");
    const s = session.getSnapshot();
    expect(s.status).toBe("note");
    expect(s.activeId).toBe("a.md");
    expect(s.initialText).toBe("# A\nbody");
    expect(s.savedText).toBe("# A\nbody");
    expect(s.dirty).toBe(false);
    expect(ticks).toBe(1);
  });

  it("change() marks dirty, then debounced autosave persists and clears dirty", async () => {
    const { session, bodies, savedMetas } = makeSession({ "a.md": "old" });
    await session.open("a.md");
    session.change("new text");
    expect(session.getSnapshot().dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(799);
    expect(bodies.get("a.md")).toBe("old"); // not yet
    await vi.advanceTimersByTimeAsync(1);
    expect(bodies.get("a.md")).toBe("new text");
    expect(session.getSnapshot().dirty).toBe(false);
    expect(savedMetas.map((m) => m.id)).toEqual(["a.md"]);
  });

  it("change() can queue lazy text and uses the supplied dirty flag", async () => {
    const { session, bodies } = makeSession({ "a.md": "old" });
    let reads = 0;
    await session.open("a.md");
    session.change(() => {
      reads++;
      return "new text";
    }, true);
    expect(reads).toBe(0);
    expect(session.getSnapshot().dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(800);
    expect(reads).toBe(1);
    expect(bodies.get("a.md")).toBe("new text");
  });

  // The serialize thunk runs inside the autosave coordinator, one layer above
  // persistNote's try/catch. A serializer that can't render a node used to leave
  // the tail rejected, and flush() rethrew it into every later navigation.
  // (`dirty` is passed explicitly, exactly as editor.tsx's onChange does — a
  // thunk-only change() would materialize it synchronously to compute dirtiness.)
  it("REGRESSION: a serialize thunk that throws toasts 'save failed' and open() still navigates", async () => {
    const { session, notices, bodies } = makeSession({ "a.md": "A", "b.md": "B" });
    await session.open("a.md");
    session.change(() => {
      throw new Error("serializer exploded");
    }, true);
    await vi.advanceTimersByTimeAsync(800);
    expect(bodies.get("a.md")).toBe("A"); // nothing written
    expect(notices.some((n) => n.startsWith("save failed"))).toBe(true);
    expect(session.getSnapshot().dirty).toBe(true); // still honest about unsaved work
    await session.open("b.md"); // used to reject: flush() rethrew the poisoned tail
    expect(session.getSnapshot().activeId).toBe("b.md");
  });

  it("change() with a clean dirty flag cancels a pending autosave", async () => {
    const { session, bodies, calls } = makeSession({ "a.md": "old" });
    await session.open("a.md");
    session.change(() => "edited", true);
    expect(session.getSnapshot().dirty).toBe(true);
    session.change(() => "old", false);
    expect(session.getSnapshot().dirty).toBe(false);
    await vi.advanceTimersByTimeAsync(800);
    expect(bodies.get("a.md")).toBe("old");
    expect(calls.filter((c) => c === "save:a.md")).toEqual([]);
  });

  it("commit bail-out: a keystroke that leaves the snapshot field-identical does not notify", async () => {
    const { session } = makeSession({ "a.md": "base" });
    await session.open("a.md");
    let ticks = 0;
    session.subscribe(() => ticks++);
    const first = session.getSnapshot();
    session.change("base+"); // dirty false -> true: notifies
    expect(ticks).toBe(1);
    session.change("base++"); // still dirty, nothing else changed: no notify
    expect(ticks).toBe(1);
    expect(session.getSnapshot()).not.toBe(first); // identity advanced once, stable since
    const stable = session.getSnapshot();
    session.change("base+++");
    expect(session.getSnapshot()).toBe(stable); // referentially stable (useSyncExternalStore contract)
    session.change("base"); // dirty true -> false: notifies
    expect(ticks).toBe(2);
  });

  it("C3: open() lands the outgoing note's save BEFORE reading the incoming note", async () => {
    const { session, calls } = makeSession({ "a.md": "A", "b.md": "B" });
    await session.open("a.md");
    session.change("edited A");
    await session.open("b.md");
    expect(calls.indexOf("save:a.md")).toBeGreaterThan(-1);
    expect(calls.indexOf("read:b.md")).toBeGreaterThan(-1);
    expect(calls.indexOf("save:a.md")).toBeLessThan(calls.indexOf("read:b.md"));
  });

  it("C4: a queued save never writes one note's text into another after a switch", async () => {
    const { session, bodies } = makeSession({ "a.md": "A", "b.md": "B" });
    await session.open("a.md");
    session.change("content A");
    await session.open("b.md"); // flush lands A
    session.change("content B");
    await vi.advanceTimersByTimeAsync(800);
    expect(bodies.get("a.md")).toBe("content A");
    expect(bodies.get("b.md")).toBe("content B");
  });

  it("open() awaits an autosave that the debounce timer already launched", async () => {
    const { session, calls, bodies } = makeSession(
      { "a.md": "A", "b.md": "B" },
      {},
      { "a.md": 50 },
    );
    const firstOpen = session.open("a.md");
    await vi.advanceTimersByTimeAsync(50);
    await firstOpen;
    session.change("A saved slowly");
    await vi.advanceTimersByTimeAsync(800); // launch save(A), still 50ms from landing

    const switchNote = session.open("b.md");
    await vi.advanceTimersByTimeAsync(49);
    expect(calls).not.toContain("read:b.md");
    await vi.advanceTimersByTimeAsync(1);
    await switchNote;
    expect(bodies.get("a.md")).toBe("A saved slowly");
    expect(calls.indexOf("save:a.md")).toBeLessThan(calls.indexOf("read:b.md"));
  });

  it("a stale in-flight save does not clear dirty after a newer edit", async () => {
    const { session, bodies } = makeSession({ "a.md": "A" }, {}, { "a.md": 50 });
    const open = session.open("a.md");
    await vi.advanceTimersByTimeAsync(50);
    await open;
    session.change("A1");
    await vi.advanceTimersByTimeAsync(800); // starts save of A1, still in flight
    session.change("A2");
    await vi.advanceTimersByTimeAsync(50); // A1 save resolves
    expect(bodies.get("a.md")).toBe("A1");
    expect(session.getSnapshot().dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(800); // A2 save resolves
    expect(bodies.get("a.md")).toBe("A2");
    expect(session.getSnapshot().dirty).toBe(false);
  });

  // REGRESSION (stability pass): save() must capture the edit sequence when :w
  // is issued — reading it when the queued operation runs compares the sequence
  // against itself, wrongly clearing dirty after a mid-queue keystroke.
  it("a keystroke right after :w keeps the buffer dirty until its own save lands", async () => {
    const { session, bodies } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    session.change("# A\nv2");
    session.save("# A\nv2"); // :w — runs on a microtask, after the next change()
    session.change("# A\nv3"); // keystroke lands before the queued save runs
    await vi.advanceTimersByTimeAsync(0); // the :w save runs + lands
    expect(bodies.get("a.md")).toBe("# A\nv2");
    expect(session.getSnapshot().dirty).toBe(true); // v3 is still unsaved
    await vi.advanceTimersByTimeAsync(800); // v3's autosave lands
    expect(bodies.get("a.md")).toBe("# A\nv3");
    expect(session.getSnapshot().dirty).toBe(false);
  });

  it("out-of-order open(): a slow earlier open does not clobber the latest", async () => {
    // a.md reads slower than b.md, so a.md resolves AFTER b.md despite being opened first.
    const { session } = makeSession({ "a.md": "A", "b.md": "B" }, {}, { "a.md": 50, "b.md": 10 });
    const pa = session.open("a.md"); // token 1, resolves at ~50ms
    const pb = session.open("b.md"); // token 2, resolves at ~10ms
    await vi.advanceTimersByTimeAsync(60);
    await Promise.all([pa, pb]);
    // The later navigation wins; the stale a.md resolution is dropped.
    expect(session.getSnapshot().activeId).toBe("b.md");
    expect(session.getSnapshot().initialText).toBe("B");
  });

  it("quit() during an in-flight open() drops the stale open (no resurrection)", async () => {
    const { session } = makeSession({ "a.md": "A" }, {}, { "a.md": 30 });
    const p = session.open("a.md"); // in flight
    session.quit(); // user bails before it resolves
    await vi.advanceTimersByTimeAsync(40);
    await p;
    expect(session.getSnapshot().status).toBe("empty"); // the late open did not re-open
  });

  // The audit's confirmed regression: reconcile() had already issued readNote(A)
  // when the user opened B; its late resolve must NOT seed buffer B with A's body
  // (which the next keystroke would then autosave into file B).
  it("reconcile() that already issued its read does not clobber a buffer switched mid-read", async () => {
    const delays: Record<string, number> = { "a.md": 50 }; // a.md reads slowly; b.md is instant
    const { session, bodies } = makeSession({ "a.md": "A v1", "b.md": "B" }, {}, delays);
    const openA = session.open("a.md");
    await vi.advanceTimersByTimeAsync(50);
    await openA; // on A, clean

    bodies.set("a.md", "A v2"); // A changed on disk → reconcile WOULD reload it
    const rp = session.reconcile(); // listNotes resolves, then it parks on readNote("a.md") (50ms)
    await vi.advanceTimersByTimeAsync(0); // let reconcile pass its guards and issue readNote("a.md")
    const op = session.open("b.md"); // user switches to B while A's read is in flight
    await vi.advanceTimersByTimeAsync(60); // both reads resolve
    await Promise.all([rp, op]);

    const s = session.getSnapshot();
    expect(s.activeId).toBe("b.md");
    expect(s.initialText).toBe("B"); // NOT "A v2" — the stale reconcile read was dropped
    expect(s.savedText).toBe("B");
  });

  it("reconcile() ignores a stale read superseded by a newer reconcile", async () => {
    const bodies = new Map<string, string>([["a.md", "v1"]]);
    let readDelay = 0;
    const meta = (id: string): NoteMeta => ({
      id,
      path: id,
      title: id.replace(/\.md$/, ""),
      tags: [],
      created: null,
      updated: 0,
      pinned: false,
    });
    const backend: Pick<
      Backend,
      "readNote" | "saveNote" | "renameNote" | "listNotes" | "recordOpen"
    > = {
      async recordOpen() {},
      async listNotes() {
        return [...bodies.keys()].map(meta);
      },
      async saveNote(id, body) {
        bodies.set(id, body);
        return meta(id);
      },
      async renameNote(id) {
        return meta(id);
      },
      async readNote(id) {
        const snapshot = bodies.get(id); // captured at DISPATCH time
        const d = readDelay;
        if (d > 0) await new Promise<void>((r) => setTimeout(r, d));
        if (snapshot === undefined) throw new Error("not found");
        return { ...meta(id), body: snapshot };
      },
    };
    const notices: string[] = [];
    const session = createEditingSession({
      backend,
      autosaveMs: 800,
      notify: (m) => notices.push(m),
      onConfigApply: () => {},
      onNoteSaved: () => {},
      onNoteRenamed: () => {},
      onNotesChanged: () => {},
    });

    await session.open("a.md"); // clean on v1

    bodies.set("a.md", "v2");
    readDelay = 100;
    const slow = session.reconcile(); // reconcile #1: dispatches a slow read, snapshots v2
    await vi.advanceTimersByTimeAsync(0); // let #1 pass listNotes and dispatch its read

    bodies.set("a.md", "v3");
    readDelay = 5;
    const fast = session.reconcile(); // reconcile #2: dispatches a fast read, snapshots v3
    await vi.advanceTimersByTimeAsync(5);
    await fast; // #2 resolves first → applies v3
    await vi.advanceTimersByTimeAsync(100);
    await slow; // #1 (stale) resolves last

    const s = session.getSnapshot();
    expect(s.savedText).toBe("v3"); // NOT regressed to "v2" by the stale read
    expect(s.initialText).toBe("v3");
  });

  it("reconcile() preserves a dirty buffer when the note is temporarily absent", async () => {
    const { session, bodies, notices } = makeSession({ "a.md": "on disk" });
    await session.open("a.md");
    session.change("only in memory");
    bodies.delete("a.md"); // transient scan omission and a delete look identical here

    await session.reconcile();
    const s = session.getSnapshot();
    expect(s.activeId).toBe("a.md");
    expect(s.dirty).toBe(true);
    expect(notices).toContain("note unavailable on disk; unsaved buffer preserved");
  });

  it("C2: editorKey changes when re-opening the SAME note at the SAME line", async () => {
    const { session } = makeSession({ "a.md": "A" });
    await session.open("a.md", 0);
    const k1 = session.getSnapshot().editorKey;
    await session.open("a.md", 0);
    const k2 = session.getSnapshot().editorKey;
    expect(k2).not.toBe(k1);
    expect(session.getSnapshot().editorKey).not.toContain("config-");
  });

  it("C5: reconcile() does NOT clobber unsaved edits", async () => {
    const { session, bodies, notices } = makeSession({ "a.md": "disk v1" });
    await session.open("a.md");
    session.change("local edit"); // dirty
    bodies.set("a.md", "disk v2"); // external change
    await session.reconcile();
    expect(session.getSnapshot().initialText).toBe("disk v1"); // mount seed unchanged
    expect(notices).not.toContain("reloaded from disk");
  });

  it("reconcile() does not reseed a buffer dirtied WHILE its read is in flight", async () => {
    const delays: Record<string, number> = { "a.md": 50 }; // a.md reads slowly
    const { session, bodies, notices } = makeSession({ "a.md": "disk v1" }, {}, delays);
    const openA = session.open("a.md");
    await vi.advanceTimersByTimeAsync(50);
    await openA; // on A, clean

    bodies.set("a.md", "disk v2"); // external change → reconcile WOULD reload a clean buffer
    const rp = session.reconcile(); // listNotes resolves, then parks on readNote("a.md") (50ms)
    await vi.advanceTimersByTimeAsync(0); // let reconcile pass its pre-read guards and issue the read
    session.change("my local edit"); // user types DURING the read → dirty
    await vi.advanceTimersByTimeAsync(60); // the read resolves
    await rp;

    const s = session.getSnapshot();
    expect(s.dirty).toBe(true); // still dirty — the buffer was NOT reseeded
    expect(s.initialText).toBe("disk v1"); // mount seed NOT bumped to "disk v2"
    expect(s.savedText).toBe("disk v1"); // saved baseline unchanged by the dropped reconcile
    expect(notices).not.toContain("reloaded from disk");
  });

  it("C5: reconcile() reloads a clean buffer when disk differs and bumps the key", async () => {
    const { session, bodies, notices } = makeSession({ "a.md": "disk v1" });
    await session.open("a.md");
    const k1 = session.getSnapshot().editorKey;
    bodies.set("a.md", "disk v2");
    await session.reconcile();
    const s = session.getSnapshot();
    expect(s.initialText).toBe("disk v2");
    expect(s.savedText).toBe("disk v2");
    expect(s.editorKey).not.toBe(k1);
    expect(notices).toContain("reloaded from disk");
  });

  it("a landed autosave refreshes the buffer's title", async () => {
    const { session } = makeSession({ "a.md": "# Untitled\n\n", "b.md": "# B\n" });
    await session.open("a.md");
    expect(session.getSnapshot().title).toBe("a"); // the fake's readNote titles by id
    session.change("# Groceries\n\n");
    await vi.advanceTimersByTimeAsync(800);
    expect(session.getSnapshot().title).toBe("Groceries");
    // a save that lands after a switch leaves the new buffer's title alone
    session.change("# Milk\n\n");
    const switched = session.open("b.md");
    await vi.advanceTimersByTimeAsync(800);
    await switched;
    expect(session.getSnapshot().title).toBe("b");
  });

  it("fresh: a created note opens fresh once; the first edit spends it", async () => {
    const { session } = makeSession({ "a.md": "# Untitled\n\n", "b.md": "B" });
    await session.open("a.md", 0, { fresh: true });
    expect(session.getSnapshot().fresh).toBe(true);
    session.change("# Groceries\n\n");
    expect(session.getSnapshot().fresh).toBe(false);
    await session.open("a.md", 0, { fresh: true });
    expect(session.getSnapshot().fresh).toBe(true);
    await session.open("b.md");
    expect(session.getSnapshot().fresh).toBe(false);
  });

  it("fresh: a reload from disk or the config overlay clears it", async () => {
    const { session, bodies } = makeSession({ "a.md": "# Untitled\n\n" });
    await session.open("a.md", 0, { fresh: true });
    bodies.set("a.md", "# From elsewhere\n");
    await session.reconcile();
    expect(session.getSnapshot().fresh).toBe(false);
    await session.open("a.md", 0, { fresh: true });
    session.openConfig("x");
    expect(session.getSnapshot().fresh).toBe(false);
    await session.quit();
    expect(session.getSnapshot().fresh).toBe(false);
  });

  // Every mutating App op fences its UI patch on the notebook generation; the
  // watcher path had no fence, so a listNotes() resolving just after a notebook
  // switch planted the OLD notebook's rows into the new one. The nav token can't
  // serve here — every open() bumps it, which would suppress real refreshes.
  it("reconcile(isStale) drops the list and the reload when the notebook changed under it", async () => {
    const { session, notesChanged, bodies } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    bodies.set("a.md", "external");
    await session.reconcile(() => true);
    expect(notesChanged).toHaveLength(0); // the sidebar keeps the new notebook's rows
    expect(session.getSnapshot().initialText).toBe("A"); // and the buffer is untouched
  });

  it("reconcile() without isStale still publishes the list", async () => {
    const { session, notesChanged, bodies } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    bodies.set("a.md", "external");
    await session.reconcile();
    expect(notesChanged).toHaveLength(1);
    expect(session.getSnapshot().initialText).toBe("external");
  });

  // reconcile() used to bail on `activeId === CONFIG_ID`, so the note parked
  // under the overlay was never checked against disk: :q reseeded the editor
  // from pre-overlay text and called it clean, and the next keystroke autosaved
  // that stale text over whatever git/sync had written.
  it("reconcile() under the config overlay refreshes the held note so :q reseeds from disk", async () => {
    const { session, notices, bodies } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    session.openConfig("x");
    bodies.set("a.md", "external");
    await session.reconcile();
    // No toast and no remount: the user is editing the config, not that note.
    expect(notices).not.toContain("reloaded from disk");
    await session.quit();
    const s = session.getSnapshot();
    expect(s.activeId).toBe("a.md");
    expect(s.initialText).toBe("external");
    expect(s.savedText).toBe("external");
    expect(s.dirty).toBe(false);
  });

  it("reconcile() under the overlay never touches a dirty held buffer", async () => {
    const { session, bodies, calls } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    session.change("typed", true);
    session.openConfig("x");
    bodies.set("a.md", "external");
    await session.reconcile();
    expect(session.getSnapshot().dirty).toBe(true);
    expect(bodies.get("a.md")).toBe("external"); // the reconcile wrote nothing
    // The dirty guard short-circuits BEFORE readNote, so the held buffer's
    // baseline can't be replaced: only the initial open ever read this note.
    // (initialText/savedText report the CONFIG buffer while the overlay is up,
    // so the read count is what's observable here.)
    expect(calls.filter((c) => c === "read:a.md")).toHaveLength(1);
  });

  it("reconcile() under the overlay forgets a held note that vanished", async () => {
    const { session, bodies } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    session.openConfig("x");
    bodies.delete("a.md");
    await session.reconcile();
    await session.quit();
    expect(session.getSnapshot().status).toBe("empty");
  });

  it("reconcile() goes empty when the active note vanished", async () => {
    const { session, bodies, notesChanged } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    bodies.delete("a.md");
    await session.reconcile();
    expect(session.getSnapshot().status).toBe("empty");
    expect(notesChanged.at(-1)).toEqual([]); // sidebar list refreshed too
    expect(session.getSnapshot().lastNoteId).toBe(null); // no dead "reopen" target
  });

  it("close() then forgetNote() drops a deleted note's reopen target", async () => {
    const { session } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    session.close();
    expect(session.getSnapshot().lastNoteId).toBe("a.md");
    session.forgetNote("a.md");
    expect(session.getSnapshot().lastNoteId).toBe(null);
  });

  it("C6: open() failure leaves the prior buffer intact and notifies", async () => {
    const { session, notices } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    const before = session.getSnapshot();
    await session.open("missing.md");
    const after = session.getSnapshot();
    expect(after.activeId).toBe("a.md");
    expect(after.initialText).toBe(before.initialText);
    expect(notices.some((m) => m.startsWith("couldn't open note"))).toBe(true);
  });

  it("C8: config is a buffer kind — save routes to onConfigApply, never saveNote", async () => {
    const { session, configApplied, calls } = makeSession();
    session.openConfig("theme dark");
    let s = session.getSnapshot();
    expect(s.status).toBe("config");
    expect(s.activeId).toBe(CONFIG_ID);
    expect(s.initialText).toBe("theme dark");
    session.save("theme light");
    s = session.getSnapshot();
    expect(configApplied).toEqual(["theme light"]);
    expect(s.savedText).toBe("theme light");
    expect(calls.some((c) => c.startsWith("save:"))).toBe(false);
  });

  it("C8: change() is a no-op for the config buffer (config never autosaves)", async () => {
    const { session, calls } = makeSession();
    session.openConfig("x");
    session.change("y");
    await vi.advanceTimersByTimeAsync(800);
    expect(calls.some((c) => c.startsWith("save:"))).toBe(false);
  });

  it("quit() from config restores the underlying note buffer (overlay preserved)", async () => {
    const { session } = makeSession({ "a.md": "A body" });
    await session.open("a.md");
    session.openConfig("config text");
    expect(session.getSnapshot().status).toBe("config");
    session.quit();
    const s = session.getSnapshot();
    expect(s.status).toBe("note");
    expect(s.activeId).toBe("a.md");
    expect(s.initialText).toBe("A body"); // the note buffer underneath was preserved
  });

  // Delete's counterpart to migrateId: the held note is gone, not relocated, so
  // `:q` must land on the empty state rather than reseed a vanished file.
  it("forgetNote under the config overlay makes :q land on the empty state", async () => {
    const { session } = makeSession({ "a.md": "A body" });
    await session.open("a.md");
    session.openConfig("x");
    session.forgetNote("a.md");
    await session.quit();
    const s = session.getSnapshot();
    expect(s.status).toBe("empty");
    expect(s.activeId).toBe(null);
  });

  it("forgetNote after :q clears the reopenLast target", async () => {
    const { session, calls } = makeSession({ "a.md": "A body" });
    await session.open("a.md");
    await session.quit();
    session.forgetNote("a.md");
    session.reopenLast();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.filter((c) => c === "read:a.md")).toHaveLength(1); // the initial open only
    expect(session.getSnapshot().status).toBe("empty");
  });

  it("forgetNote is a no-op for the active note and unrelated ids", async () => {
    const { session } = makeSession({ "a.md": "A body" });
    await session.open("a.md");
    session.forgetNote("a.md"); // active → the caller navigates away instead
    expect(session.getSnapshot().activeId).toBe("a.md");
    session.forgetNote("zzz.md"); // never held
    expect(session.getSnapshot().activeId).toBe("a.md");
  });

  // The bug: delete gated its autosave pause on the note being ACTIVE, so a note
  // typed in and then covered by the config overlay kept its queued save. The
  // file was removed and the 800ms timer recreated it.
  it("REGRESSION: cancelAutosave + forgetNote under the overlay drops the held note's queued save", async () => {
    const { session, bodies, calls } = makeSession({ "a.md": "A body" });
    await session.open("a.md");
    session.change("typed", true);
    session.openConfig("x");
    await session.cancelAutosave();
    session.forgetNote("a.md");
    await vi.advanceTimersByTimeAsync(1000);
    expect(bodies.get("a.md")).toBe("A body"); // never rewritten
    expect(calls.filter((c) => c === "save:a.md")).toEqual([]);
  });

  // REGRESSION (stability pass): an autosave landing while the config buffer
  // overlays the note must still advance the note's baseline — otherwise :q
  // reseeds the editor from pre-edit text and the next autosave overwrites the
  // newer disk content with it.
  it("an autosave landing under the config overlay updates the note baseline", async () => {
    const { session, bodies } = makeSession({ "a.md": "old" });
    await session.open("a.md");
    session.change("new text"); // autosave scheduled
    session.openConfig("theme dark"); // overlay — the note buffer is preserved
    await vi.advanceTimersByTimeAsync(800); // autosave fires while config is open
    expect(bodies.get("a.md")).toBe("new text");
    session.quit(); // back to the note
    const s = session.getSnapshot();
    expect(s.activeId).toBe("a.md");
    expect(s.initialText).toBe("new text"); // NOT the stale open-time seed
    expect(s.savedText).toBe("new text");
    expect(s.dirty).toBe(false);
  });

  it("quit() from a note goes empty; reopenLast() reopens it", async () => {
    const { session } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    session.quit();
    expect(session.getSnapshot().status).toBe("empty");
    expect(session.getSnapshot().lastNoteId).toBe("a.md");
    session.reopenLast();
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getSnapshot().activeId).toBe("a.md");
  });

  it("immediate reopen waits for the save started by quit()", async () => {
    const { session } = makeSession({ "a.md": "A" }, {}, { "a.md": 50 });
    const firstOpen = session.open("a.md");
    await vi.advanceTimersByTimeAsync(50);
    await firstOpen;
    session.change("edited before quit");

    const quit = session.quit();
    session.reopenLast();
    await vi.advanceTimersByTimeAsync(50);
    await quit;
    await vi.advanceTimersByTimeAsync(50);
    expect(session.getSnapshot().initialText).toBe("edited before quit");
  });

  it("cancelAutosave() drops a queued save so a later delete can't be resurrected", async () => {
    const { session, bodies } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    session.change("edited");
    session.cancelAutosave();
    await vi.advanceTimersByTimeAsync(800);
    expect(bodies.get("a.md")).toBe("A"); // the queued save never fired
  });

  it("cancelAutosave() awaits a timer-fired save before deletion may proceed", async () => {
    const { session, bodies } = makeSession({ "a.md": "A" }, {}, { "a.md": 50 });
    const firstOpen = session.open("a.md");
    await vi.advanceTimersByTimeAsync(50);
    await firstOpen;
    session.change("already writing");
    await vi.advanceTimersByTimeAsync(800);

    let readyToDelete = false;
    const barrier = session.cancelAutosave().then(() => {
      readyToDelete = true;
    });
    await vi.advanceTimersByTimeAsync(49);
    expect(readyToDelete).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await barrier;
    expect(bodies.get("a.md")).toBe("already writing");
  });

  it("resumeAutosave() restores the latest edit after a failed delete", async () => {
    const { session, bodies } = makeSession({ "a.md": "A" });
    await session.open("a.md");
    session.change("before delete");
    await session.cancelAutosave();
    session.change("typed while delete was pending");
    await vi.advanceTimersByTimeAsync(800);
    expect(bodies.get("a.md")).toBe("A"); // paused: cannot race after delete

    session.resumeAutosave(); // backend delete failed; restore durability
    await vi.advanceTimersByTimeAsync(800);
    expect(bodies.get("a.md")).toBe("typed while delete was pending");
  });

  it("explicit save renames the file to match the title, migrating the id without a remount", async () => {
    const { session, calls, renamed, bodies } = makeSession({ "untitled.md": "# Untitled\n\n" });
    await session.open("untitled.md");
    const keyBefore = session.getSnapshot().editorKey;
    session.change("# Hello World\n\nbody"); // type a real title
    session.save("# Hello World\n\nbody"); // :w
    await vi.advanceTimersByTimeAsync(0); // flush persist + rename microtasks
    const s = session.getSnapshot();
    expect(s.activeId).toBe("hello-world.md"); // id migrated to the slugged filename
    expect(s.editorKey).toBe(keyBefore); // key unchanged → editor repoints, no remount
    expect(bodies.has("hello-world.md")).toBe(true);
    expect(bodies.has("untitled.md")).toBe(false);
    expect(calls).toContain("rename:untitled.md");
    expect(renamed).toEqual([
      {
        oldId: "untitled.md",
        meta: expect.objectContaining({ id: "hello-world.md", title: "Hello World" }),
      },
    ]);
  });

  it("explicit save skips the rename IPC when the filename already matches the title", async () => {
    const { session, calls, renamed } = makeSession({ "hello.md": "# Hello\n" });
    await session.open("hello.md");
    session.save("# Hello\n");
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getSnapshot().activeId).toBe("hello.md");
    // The pre-check (stem vs the saved meta's title slug) short-circuits the
    // round-trip entirely — the common `:w` costs one IPC, not two.
    expect(calls).not.toContain("rename:hello.md");
    expect(renamed).toEqual([]); // nothing migrated
  });

  it("the rename pre-check strips the note's directory from the stem", async () => {
    const { session, calls, renamed } = makeSession({ "journal/hello.md": "# Hello\n" });
    await session.open("journal/hello.md");
    session.save("# Hello\n");
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).not.toContain("rename:journal/hello.md"); // nested no-op skipped too
    expect(renamed).toEqual([]);
  });

  // REGRESSION (review): the JS slug strips Unicode alphanumerics that Rust's
  // slugify keeps, so the pre-check is only trusted for ASCII titles — a
  // non-ASCII title must still send the IPC and let the backend decide.
  it("a non-ASCII title bypasses the pre-check and asks the backend to rename", async () => {
    const { session, calls } = makeSession({ "untitled.md": "# Untitled\n" });
    await session.open("untitled.md");
    session.save("# 日記\n");
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toContain("rename:untitled.md"); // delegated, not skipped
  });

  // REGRESSION (review): noteInitial must follow every landed save, so a later
  // remount (vim-mode toggle) reseeds from the last-saved text, not the text
  // the note had when it was opened.
  it("a landed autosave updates the mount seed (initialText) in lockstep", async () => {
    const { session } = makeSession({ "a.md": "old" });
    await session.open("a.md");
    session.change("# A\n\nnew body");
    await vi.advanceTimersByTimeAsync(800); // autosave lands
    const s = session.getSnapshot();
    expect(s.initialText).toBe("# A\n\nnew body");
    expect(s.savedText).toBe("# A\n\nnew body");
    expect(s.dirty).toBe(false);
  });

  // Frecency: only USER navigation records an open — the watcher's reconcile
  // reads the note directly and must not inflate the ranking.
  it("open() records a frecency open; reconcile() does not", async () => {
    const { session, calls } = makeSession({ "a.md": "one", "b.md": "two" });
    await session.open("a.md");
    await session.open("b.md");
    expect(calls.filter((c) => c === "open:a.md").length).toBe(1);
    expect(calls.filter((c) => c === "open:b.md").length).toBe(1);
    await session.reconcile();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.filter((c) => c.startsWith("open:")).length).toBe(2); // unchanged
  });

  // REGRESSION (review): open() must AWAIT the outgoing flush before reading —
  // a same-note reopen that reads concurrently can seed pre-flush bytes.
  it("open() reads only after the flushed save has landed", async () => {
    const { session, calls } = makeSession({ "a.md": "old" }, {}, { "a.md": 20 });
    const first = session.open("a.md");
    await vi.advanceTimersByTimeAsync(20); // initial (delayed) read lands
    await first;
    session.change("# A\n\nedited");
    const reopen = session.open("a.md"); // flushes the queued autosave first
    await vi.advanceTimersByTimeAsync(0);
    // the save IPC is in flight; the read must NOT have been issued yet
    expect(calls.filter((c) => c === "read:a.md").length).toBe(1);
    expect(calls).toContain("save:a.md");
    await vi.advanceTimersByTimeAsync(50); // save lands → read issued → resolves
    await reopen;
    expect(session.getSnapshot().initialText).toBe("# A\n\nedited"); // post-flush bytes
    expect(session.getSnapshot().dirty).toBe(false);
  });

  it("autosave never triggers a rename (only explicit save does)", async () => {
    const { session, calls, renamed } = makeSession({ "untitled.md": "# Untitled\n" });
    await session.open("untitled.md");
    session.change("# Hello World\n\nbody");
    await vi.advanceTimersByTimeAsync(800); // autosave fires
    expect(calls).toContain("save:untitled.md");
    expect(calls).not.toContain("rename:untitled.md"); // autosave did NOT rename
    expect(renamed).toEqual([]);
    expect(session.getSnapshot().activeId).toBe("untitled.md");
  });

  // REGRESSION (review): a keystroke during the rename round-trip queued an
  // autosave pinned to the OLD path, which later recreated the renamed-away file.
  it("an autosave queued during the rename follows the new id (no file resurrection)", async () => {
    const { session, bodies, calls } = makeSession(
      { "untitled.md": "# Untitled\n" },
      {},
      { "rename:untitled.md": 50 }, // rename IPC in flight for 50ms
    );
    await session.open("untitled.md");
    session.save("# Hello World\n\nbody"); // persist lands, rename parked on the timer
    session.change("# Hello World\n\nbody + typed during rename"); // pins autosave to the OLD id
    await vi.advanceTimersByTimeAsync(50); // rename resolves → id migrates + repin
    expect(session.getSnapshot().activeId).toBe("hello-world.md");
    await vi.advanceTimersByTimeAsync(800); // the queued autosave fires
    expect(bodies.has("untitled.md")).toBe(false); // NOT resurrected
    expect(bodies.get("hello-world.md")).toBe("# Hello World\n\nbody + typed during rename");
    expect(calls).toContain("save:hello-world.md"); // the autosave followed the rename
    expect(session.getSnapshot().dirty).toBe(false); // and settled the buffer
  });

  it("switching notes waits for an in-flight save+rename before reading the destination", async () => {
    const { session, renamed } = makeSession(
      { "untitled.md": "# Hello World\n", "b.md": "B" },
      {},
      { "b.md": 10, "rename:untitled.md": 50 },
    );
    await session.open("untitled.md");
    session.save("# Hello World\n");
    const openB = session.open("b.md"); // waits on rename first, then the 10ms read
    await vi.advanceTimersByTimeAsync(0); // persist resolves; rename passes its guard, parks on 50ms
    await vi.advanceTimersByTimeAsync(49);
    expect(session.getSnapshot().activeId).toBe("untitled.md");
    await vi.advanceTimersByTimeAsync(1); // rename resolves
    await vi.advanceTimersByTimeAsync(10); // b.md opens only after the barrier
    await openB;
    expect(session.getSnapshot().title).toBe("b");
    const s = session.getSnapshot();
    expect(s.activeId).toBe("b.md");
    expect(s.title).toBe("b"); // NOT "Hello World"
    // the sidebar swap still happened for the renamed row
    expect(renamed).toEqual([
      { oldId: "untitled.md", meta: expect.objectContaining({ id: "hello-world.md" }) },
    ]);
  });

  // REGRESSION (review): a failed explicit save must not chain into a rename
  // derived from the stale on-disk content.
  it("a failed explicit save does not trigger a rename", async () => {
    const { session, calls, notices, failingSaves } = makeSession({ "a.md": "# New Title\n" });
    await session.open("a.md");
    failingSaves.add("a.md");
    session.save("# New Title\n\nmore");
    await vi.advanceTimersByTimeAsync(0); // flush the save+rename microtask chain
    expect(notices.some((m) => m.startsWith("save failed"))).toBe(true);
    expect(calls).toContain("save:a.md");
    expect(calls).not.toContain("rename:a.md"); // gated on save success
  });
});

// Every note write goes through the session's one queue and reads its target
// path when it RUNS: a write queued before a rename-on-save follows the rename,
// and an autosave can never overtake (or outlive the barrier of) a later write.
describe("write queue", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("a double save after a retitle writes only the new path", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a", "b.md": "# b" });
    await session.open("a.md");
    session.change("# New");
    session.save("# New");
    session.save("# New"); // queued before the first save's rename landed
    await vi.runAllTimersAsync();
    await session.flush();
    expect([...bodies.keys()].sort()).toEqual(["b.md", "new.md"]);
    expect(session.getSnapshot().activeId).toBe("new.md");
  });

  it("an autosave that fires during the rename IPC follows the rename", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a" }, {}, { "rename:a.md": 1000 });
    await session.open("a.md");
    session.change("# New");
    session.save("# New");
    await vi.advanceTimersByTimeAsync(0); // the write lands, the rename is in flight
    session.change("# New\nmore");
    await vi.advanceTimersByTimeAsync(800); // the debounce fires while the rename is in flight
    await vi.advanceTimersByTimeAsync(200); // the rename lands
    await vi.runAllTimersAsync();
    await session.flush();
    expect(bodies.has("a.md")).toBe(false);
    expect(bodies.get("new.md")).toBe("# New\nmore");
  });

  it("writes land in edit order when the first write is slow", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a" }, {}, { "a.md": 1000 });
    const o = session.open("a.md");
    await vi.advanceTimersByTimeAsync(1000);
    await o;
    session.change("# a\n1");
    await vi.advanceTimersByTimeAsync(800); // write 1 starts and takes 1000ms
    session.change("# a\n2");
    await vi.advanceTimersByTimeAsync(800); // autosave 2 fires while write 1 is in flight
    session.change("# a\n3");
    session.save("# a\n3");
    const p = session.flush();
    await vi.runAllTimersAsync();
    await p;
    expect(bodies.get("a.md")).toBe("# a\n3");
    expect(session.getSnapshot().dirty).toBe(false);
  });

  it("cancelAutosave() waits for an autosave that is waiting behind a slow write", async () => {
    const { session, calls } = makeSession({ "a.md": "# a" }, {}, { "a.md": 1000 });
    const o = session.open("a.md");
    await vi.advanceTimersByTimeAsync(1000);
    await o;
    session.change("# a\n1");
    await vi.advanceTimersByTimeAsync(800);
    session.change("# a\n2");
    await vi.advanceTimersByTimeAsync(800);
    let callsAtBarrier = -1;
    const b = session.cancelAutosave().then(() => {
      callsAtBarrier = calls.length;
    });
    await vi.runAllTimersAsync();
    await b;
    expect(calls.slice(callsAtBarrier).filter((c) => c.startsWith("save:"))).toEqual([]);
  });
});

// The editor's clean baseline advances only when a save lands, so an undo back
// to it while a newer write is still in flight reads "clean" too early. The
// session must still write the reverted text, or disk keeps what was undone.
describe("undo during an in-flight save", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function openSlow() {
    const s = makeSession({ "a.md": "# a" }, {}, { "a.md": 100 });
    const o = s.session.open("a.md");
    await vi.advanceTimersByTimeAsync(100);
    await o;
    return s;
  }

  it("an undo during an in-flight autosave reaches disk", async () => {
    const { session, bodies } = await openSlow();
    session.change("# a\nT2");
    await vi.advanceTimersByTimeAsync(800); // the write of T2 starts and takes 100ms
    session.change("# a", false); // the editor reports clean
    const p = session.flush();
    await vi.runAllTimersAsync();
    await p;
    expect(bodies.get("a.md")).toBe("# a");
    expect(session.getSnapshot().dirty).toBe(false);
  });

  it("clean is not reported while disk differs", async () => {
    const { session, bodies } = await openSlow();
    session.change("# a\nT2");
    await vi.advanceTimersByTimeAsync(800);
    session.change("# a\nT3");
    await vi.advanceTimersByTimeAsync(100); // T2 lands; T3 is still debouncing
    session.change("# a", false);
    const p = session.flush();
    await vi.runAllTimersAsync();
    await p;
    expect(bodies.get("a.md")).toBe("# a");
    expect(session.getSnapshot().dirty).toBe(false);
  });

  // The editor's thunk returns the CANONICAL serialization, which can differ
  // from a never-saved note's raw disk text (`*em*` vs `_em_`). An undo back to
  // the opened doc must not land that reformat: opening never writes.
  it("an undo back to the opened text writes no reformat", async () => {
    const { session, calls } = makeSession({ "a.md": "# a\n*em*" });
    await session.open("a.md");
    const thunk = () => "# a\n_em_";
    session.change(thunk, true);
    session.change(thunk, false);
    await vi.advanceTimersByTimeAsync(2000);
    await session.flush();
    expect(calls.filter((c) => c.startsWith("save:"))).toEqual([]);
    expect(session.getSnapshot().dirty).toBe(false);
  });

  it("an undo with nothing in flight still cancels the pending save", async () => {
    const { session, calls } = makeSession({ "a.md": "# a" });
    await session.open("a.md");
    session.change("# a\nT2");
    session.change("# a", false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls.filter((c) => c.startsWith("save:"))).toEqual([]);
    expect(session.getSnapshot().dirty).toBe(false);
  });
});

// app.tsx's delete/pin/move flows pause autosave across their IPC (flush →
// cancelAutosave → IPC → open on success / resumeAutosave on failure). These
// tests play the IPC themselves by mutating "disk" between the two calls.
describe("autosave pause", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("Mod-s during the pause writes nothing; a failed delete still keeps the edit", async () => {
    const { session, bodies, calls } = makeSession({ "a.md": "# a" });
    await session.open("a.md");
    await session.cancelAutosave();
    session.save("# a\nX");
    await vi.runAllTimersAsync();
    expect(calls.filter((c) => c.startsWith("save:"))).toEqual([]);
    session.resumeAutosave();
    await vi.runAllTimersAsync();
    await session.flush();
    expect(bodies.get("a.md")).toBe("# a\nX");
  });

  it("typing during the post-delete open does not recreate the note", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a", "b.md": "# b" }, {}, { "b.md": 100 });
    await session.open("a.md");
    await session.cancelAutosave();
    bodies.delete("a.md"); // the delete IPC landed
    const p = session.open("b.md");
    session.change("# a\nT3"); // the old editor is still mounted until the read resolves
    await vi.runAllTimersAsync();
    await p;
    expect(bodies.has("a.md")).toBe(false);
    expect(session.getSnapshot().activeId).toBe("b.md");
  });

  it("typing during the post-pin reopen does not unpin", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a" }, {}, { "a.md": 100 });
    const o = session.open("a.md");
    await vi.advanceTimersByTimeAsync(100);
    await o;
    await session.cancelAutosave();
    bodies.set("a.md", "---\npinned: true\n---\n# a"); // the pin IPC landed
    const p = session.open("a.md");
    await vi.advanceTimersByTimeAsync(0);
    session.change("# a\nT3");
    await vi.runAllTimersAsync();
    await p;
    expect(bodies.get("a.md")).toBe("---\npinned: true\n---\n# a");
  });

  it("a same-note goto keeps typing done during the read", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a" }, {}, { "a.md": 100 });
    const o = session.open("a.md");
    await vi.advanceTimersByTimeAsync(100);
    await o;
    // What the editor SHOWS is the seed it last remounted on (a landed save
    // advances initialText without a remount), so record it per editorKey.
    let key = session.getSnapshot().editorKey;
    let mountedOn = session.getSnapshot().initialText;
    session.subscribe(() => {
      const s = session.getSnapshot();
      if (s.editorKey !== key) {
        key = s.editorKey;
        mountedOn = s.initialText;
      }
    });
    const p = session.open("a.md", 3);
    await vi.advanceTimersByTimeAsync(0);
    session.change("# a\nT2");
    await vi.runAllTimersAsync();
    await p;
    await session.flush();
    expect(session.getSnapshot().initialText).toBe(bodies.get("a.md"));
    expect(bodies.get("a.md")).toBe("# a\nT2");
    expect(mountedOn).toBe("# a\nT2"); // the goto remount shows the typed text
    expect(session.getSnapshot().dirty).toBe(false);
  });
});

// The config buffer is an overlay over the held note: the note's debouncing
// edit must survive a config save, and :q must remount on that newest edit.
describe("config overlay keeps the held edit", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saving the config keeps the note's pending autosave", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a" });
    await session.open("a.md");
    session.change("# a\nT2");
    session.openConfig("cfg");
    session.save("cfg2");
    const q = session.quit();
    await vi.runAllTimersAsync();
    await q;
    expect(bodies.get("a.md")).toBe("# a\nT2");
  });

  it(":q before the autosave lands remounts on the newest text", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a" });
    await session.open("a.md");
    session.change("# a\nT2");
    session.openConfig("cfg");
    const q = session.quit();
    expect(session.getSnapshot().initialText).toBe("# a\nT2");
    expect(session.getSnapshot().dirty).toBe(true);
    await vi.runAllTimersAsync();
    await q;
    expect(bodies.get("a.md")).toBe("# a\nT2");
    expect(session.getSnapshot().dirty).toBe(false);
  });
});

// A watcher read that started before a newer edit+save must not reseed the
// buffer, and no note may open while a notebook switch is in flight.
describe("stale read and switch fences", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reconcile() drops a read that started before an edit whose autosave landed", async () => {
    const fb = fakeBackend({ "a.md": "# a" });
    let slowReads = false;
    // Local wrapper: reads are slower than saves here, without changing the
    // shared fakeBackend that every other test uses. The body is taken when the
    // read is ISSUED and only the reply is delayed — a stale read holds the
    // bytes from before the save that lands while it is in flight.
    const backend: typeof fb.backend = {
      ...fb.backend,
      async readNote(id) {
        const doc = await fb.backend.readNote(id);
        await new Promise<void>((r) => setTimeout(r, slowReads ? 2000 : 0));
        return doc;
      },
    };
    const notices: string[] = [];
    const session = createEditingSession({
      backend,
      autosaveMs: 800,
      notify: (m) => notices.push(m),
      onConfigApply: () => {},
      onNoteSaved: () => {},
      onNoteRenamed: () => {},
      onNotesChanged: () => {},
    });
    const o = session.open("a.md");
    await vi.advanceTimersByTimeAsync(0);
    await o;
    slowReads = true;
    const r = session.reconcile();
    await vi.advanceTimersByTimeAsync(0); // the list resolves; the read is issued (2000ms)
    session.change("# a\nT2");
    await vi.advanceTimersByTimeAsync(800); // the autosave fires and lands at once
    await vi.advanceTimersByTimeAsync(1200); // the stale read resolves
    await r;
    expect(session.getSnapshot().initialText).toBe("# a\nT2");
    expect(fb.bodies.get("a.md")).toBe("# a\nT2");
    expect(notices).not.toContain("reloaded from disk");
  });

  it("holdNavigation() refuses open() until releaseNavigation()", async () => {
    const { session, calls } = makeSession({ "a.md": "# a", "b.md": "# b" });
    await session.open("a.md");
    session.close();
    session.holdNavigation();
    await session.open("b.md");
    expect(session.getSnapshot().activeId).toBe(null);
    expect(calls).not.toContain("read:b.md");
    session.releaseNavigation();
    await session.open("b.md");
    expect(session.getSnapshot().activeId).toBe("b.md");
  });

  it("releaseNavigation() is idempotent", async () => {
    const { session } = makeSession({ "a.md": "# a", "b.md": "# b" });
    session.holdNavigation();
    session.releaseNavigation();
    session.releaseNavigation();
    await session.open("b.md");
    expect(session.getSnapshot().activeId).toBe("b.md");
  });
});

// migrateId is the rename-on-save tail exposed for App's move-to-folder and
// folder-rename flows: the backend already produced a new id for the same
// content, and the session must follow it without a remount.
describe("migrateId", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const movedMeta = (id: string, title = "a"): NoteMeta => ({
    id,
    path: id,
    title,
    tags: [],
    created: null,
    updated: 0,
    pinned: false,
  });

  it("repins a queued autosave so it lands at the new id, and migrates the buffer", async () => {
    const { session, bodies } = makeSession({ "a.md": "old" });
    await session.open("a.md");
    session.change("edited", true);
    session.migrateId("a.md", movedMeta("work/a.md", "moved title"));
    const s = session.getSnapshot();
    expect(s.activeId).toBe("work/a.md");
    expect(s.title).toBe("moved title");
    await vi.advanceTimersByTimeAsync(800);
    expect(bodies.get("work/a.md")).toBe("edited"); // the save followed the move
    expect(bodies.get("a.md")).toBe("old"); // the old path was never rewritten
  });

  it("does not touch the active buffer when a DIFFERENT note migrated", async () => {
    const { session } = makeSession({ "a.md": "# a", "b.md": "# b" });
    await session.open("b.md");
    session.migrateId("a.md", movedMeta("work/a.md"));
    const s = session.getSnapshot();
    expect(s.activeId).toBe("b.md");
    expect(s.title).toBe("b");
  });

  it("migrates lastNoteId so reopenLast follows the move", async () => {
    const { session, bodies } = makeSession({ "a.md": "# a" });
    await session.open("a.md");
    await session.quit();
    expect(session.getSnapshot().status).toBe("empty");
    bodies.set("work/a.md", "# a"); // "disk" after the move
    session.migrateId("a.md", movedMeta("work/a.md"));
    expect(session.getSnapshot().lastNoteId).toBe("work/a.md");
    session.reopenLast();
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getSnapshot().activeId).toBe("work/a.md");
  });

  it("is a commit-free no-op when the id did not change", async () => {
    const { session } = makeSession({ "a.md": "# a" });
    await session.open("a.md");
    let ticks = 0;
    session.subscribe(() => ticks++);
    session.migrateId("a.md", movedMeta("a.md"));
    expect(ticks).toBe(0);
  });
});

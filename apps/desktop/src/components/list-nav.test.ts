import { describe, expect, it } from "vitest";
import {
  clampStep,
  cycleIndex,
  fuzzyMatch,
  listStep,
  PAGE_STEP,
  parentDir,
  rangesFrom,
  rankFuzzy,
} from "./list-nav";

const key = (k: string, mods: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => ({
  key: k,
  ctrlKey: mods.ctrlKey ?? false,
  shiftKey: mods.shiftKey ?? false,
});

describe("fuzzyMatch", () => {
  it("returns null when the query is not a subsequence", () => {
    expect(fuzzyMatch("xyz", "New note")).toBeNull();
  });

  it("matches everything with an empty query", () => {
    expect(fuzzyMatch("", "anything")).toEqual({ score: 0, positions: [] });
  });

  it("is case-insensitive and reports positions into the original text", () => {
    expect(fuzzyMatch("NOTE", "New note")?.positions).toEqual([4, 5, 6, 7]);
  });

  it("ranks prefix > word-start substring > inner substring > scattered", () => {
    const prefix = fuzzyMatch("pin", "Pin note")!.score;
    const wordStart = fuzzyMatch("note", "Pin note")!.score;
    const inner = fuzzyMatch("pin", "Unpin note")!.score;
    const scattered = fuzzyMatch("pn", "Pin note")!.score;
    expect(prefix).toBeGreaterThanOrEqual(300);
    expect(wordStart).toBeGreaterThanOrEqual(200);
    expect(wordStart).toBeLessThan(300);
    expect(inner).toBeGreaterThanOrEqual(100);
    expect(inner).toBeLessThan(200);
    expect(scattered).toBeLessThan(100);
  });

  it("prefers a word-start occurrence over an earlier inner one", () => {
    // "old" sits inside "folder" before the word "older"
    expect(fuzzyMatch("old", "folder older")!.positions).toEqual([7, 8, 9]);
  });

  it("ranks a shorter text above a longer one with the same match", () => {
    expect(fuzzyMatch("rename", "Rename note")!.score).toBeGreaterThan(
      fuzzyMatch("rename", "Rename folder…")!.score,
    );
  });

  it("lands scattered characters on word starts when the rest still fits", () => {
    expect(fuzzyMatch("tsb", "Toggle sidebar")!.positions).toEqual([0, 7, 11]);
    // the n in "Snap" is mid-word; the n of "note" starts one and "p" still fits
    expect(fuzzyMatch("np", "Snap note pad")!.positions).toEqual([5, 10]);
  });

  it("treats a camelCase hump as a word start", () => {
    expect(fuzzyMatch("bar", "sideBar")!.score).toBeGreaterThanOrEqual(200);
  });

  it("keeps positions aligned when lowercasing changes a character's length", () => {
    // "İ".toLowerCase() is two UTF-16 units; the fold must not shift indices.
    const m = fuzzyMatch("x", "İx");
    expect(m?.positions).toEqual([1]);
  });
});

describe("rankFuzzy", () => {
  const items = ["Unpin note", "Pin note", "Spin cycle", "Delete"];
  const one = (s: string) => [{ text: s }];

  it("keeps input order for an empty query", () => {
    expect(rankFuzzy(items, "  ", one).map((r) => r.item)).toEqual(items);
  });

  it("filters out non-matches and sorts best first", () => {
    expect(rankFuzzy(items, "pin", one).map((r) => r.item)).toEqual([
      "Pin note",
      "Spin cycle", // an earlier inner hit than Unpin's
      "Unpin note",
    ]);
  });

  it("keeps the input order for ties", () => {
    const r = rankFuzzy(["ab", "ab", "ab"], "ab", (s) => [{ text: s }]);
    expect(r.map((x) => x.item)).toEqual(["ab", "ab", "ab"]);
  });

  it("reports which field won and applies offsets and minimums", () => {
    const fields = (s: { name: string; path: string }) => [
      { text: s.name },
      { text: s.path, offset: -290, min: 100 },
    ];
    const nbs = [
      { name: "journal", path: "/home/me/journal" },
      { name: "work", path: "/home/me/notes/work" },
    ];
    const notes = rankFuzzy(nbs, "notes", fields);
    expect(notes.map((r) => r.item.name)).toEqual(["work"]);
    expect(notes[0].field).toBe(1);
    // a scattered hit in the path doesn't count: "hm" is only a subsequence
    expect(rankFuzzy(nbs, "hm", fields)).toEqual([]);
    expect(rankFuzzy(nbs, "jour", fields)[0].field).toBe(0);
  });
});

describe("rangesFrom", () => {
  it("merges runs", () => {
    expect(rangesFrom([0, 1, 2, 5, 7, 8])).toEqual([
      [0, 3],
      [5, 6],
      [7, 9],
    ]);
  });
});

describe("listStep / clampStep", () => {
  it("maps the arrow, emacs and page keys", () => {
    expect(listStep(key("ArrowDown"))).toBe(1);
    expect(listStep(key("ArrowUp"))).toBe(-1);
    expect(listStep(key("n", { ctrlKey: true }))).toBe(1);
    expect(listStep(key("p", { ctrlKey: true }))).toBe(-1);
    expect(listStep(key("PageDown"))).toBe(PAGE_STEP);
    expect(listStep(key("PageUp"))).toBe(-PAGE_STEP);
    expect(listStep(key("n"))).toBeNull();
  });

  it("maps Tab only when asked", () => {
    expect(listStep(key("Tab"))).toBeNull();
    expect(listStep(key("Tab"), { tab: true })).toBe(1);
    expect(listStep(key("Tab", { shiftKey: true }), { tab: true })).toBe(-1);
  });

  it("clamps to the list", () => {
    expect(clampStep(0, -1, 5)).toBe(0);
    expect(clampStep(3, PAGE_STEP, 5)).toBe(4);
    expect(clampStep(0, 1, 0)).toBe(0);
  });
});

describe("cycleIndex", () => {
  it("wraps both ways and enters from outside", () => {
    expect(cycleIndex(1, 2, 1)).toBe(0);
    expect(cycleIndex(0, 2, -1)).toBe(1);
    expect(cycleIndex(-1, 3, 1)).toBe(0);
    expect(cycleIndex(-1, 3, -1)).toBe(2);
    expect(cycleIndex(-1, 0, 1)).toBe(-1);
  });
});

describe("parentDir", () => {
  it("handles POSIX paths", () => {
    expect(parentDir("/a/b")).toBe("/a");
    expect(parentDir("/a/b/")).toBe("/a");
    expect(parentDir("/a")).toBe("/");
    expect(parentDir("a")).toBe("");
    expect(parentDir(null)).toBe("");
    expect(parentDir("")).toBe("");
  });

  it("handles Windows paths", () => {
    expect(parentDir("C:\\Users\\me\\notes")).toBe("C:\\Users\\me");
    expect(parentDir("C:\\notes")).toBe("C:\\");
    expect(parentDir("C:\\notes\\")).toBe("C:\\");
    expect(parentDir("C:/Users/me/notes")).toBe("C:/Users/me");
    expect(parentDir("\\\\server\\share\\notes")).toBe("\\\\server\\share");
  });
});

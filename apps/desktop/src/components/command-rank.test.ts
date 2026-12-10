import { describe, expect, it } from "vitest";
import { COMMANDS } from "../editor/commands";
import { TRASH } from "../trash-name";
import { EX_FIELD, rankCommands } from "./list-nav";

// The command palette ranks the REAL command table. The e2e `runCommand`
// helpers type a query and press Enter, so the top row for each of those
// queries is load-bearing: pin it here, where a scoring change shows up at once.
const palette = COMMANDS.filter((c) => c.inPalette !== false);
const top = (q: string, commands = palette) => rankCommands(commands, q)[0]?.item.id;
const idOf = (title: string) => COMMANDS.find((c) => c.title === title)?.id;

describe("rankCommands", () => {
  it.each([
    ["trash", `Move note to ${TRASH}`],
    ["move note to", `Move note to ${TRASH}`],
    ["duplicate", "Duplicate note"],
    ["move to folder", "Move to folder…"],
    ["notesiderc", "Edit ~/.notesiderc"],
    ["add column right", "Table: add column right"],
    ["collapse all folders", "Collapse all folders"],
    ["expand all folders", "Expand all folders"],
    ["sidebar", "Toggle sidebar"],
    ["rename", "Rename note"],
  ])("%s → %s", (q, title) => {
    expect(top(q)).toBe(idOf(title));
  });

  it("pin note / unpin pick their command when both are offered", () => {
    expect(top("pin note")).toBe(idOf("Pin note"));
    expect(top("unpin")).toBe(idOf("Unpin note"));
  });

  it("still finds the trash commands by the old word", () => {
    const ids = rankCommands(palette, "delete").map((r) => r.item.id);
    expect(ids).toContain("delete");
    expect(ids).toContain("deleteFolder");
  });

  it("finds commands by ex name", () => {
    expect(top("mkdir")).toBe(idOf("New folder…"));
    expect(top("foldall")).toBe(idOf("Collapse all folders"));
    expect(top("colorscheme")).toBe(idOf("Change theme"));
    const r = rankCommands(palette, "colorscheme")[0];
    expect(r.field).toBeGreaterThanOrEqual(EX_FIELD);
  });

  it("keeps the table order for an empty query", () => {
    expect(rankCommands(palette, "").map((r) => r.item.id)).toEqual(palette.map((c) => c.id));
  });

  it("ranks a title match above an ex-name or group match of the same kind", () => {
    // "new" is a title prefix (New note) and an ex name (:new) of the same
    // command, and "Note" is a group; the title must win and be highlighted
    const r = rankCommands(palette, "new")[0];
    expect(r.item.id).toBe(idOf("New note"));
    expect(r.field).toBe(0);
  });
});

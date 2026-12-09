// The `/` menu's filter: a fuzzy title match, or a keyword prefix.
import { describe, expect, it } from "vitest";
import { filterSlashItems } from "./slash-menu";

const titles = (q: string) => filterSlashItems(q).map((i) => i.title);

describe("slash menu filter", () => {
  it.each([
    ["todo", ["Task list"]],
    ["checkbox", ["Task list"]],
    ["hr", ["Divider"]],
    ["divider", ["Divider"]],
    ["latex", ["Math block", "Inline math"]],
    ["equation", ["Math block", "Inline math"]],
    ["warning", ["Warning callout"]],
    ["quote", ["Quote"]],
    ["quo", ["Quote"]],
    ["table", ["Table"]],
    ["paragraph", ["Text"]],
  ])("%j finds %j", (q, want) => {
    expect(titles(q)).toEqual(want);
  });

  it("every callout kind is offered", () => {
    expect(titles("callout")).toEqual([
      "Note callout",
      "Tip callout",
      "Important callout",
      "Warning callout",
      "Caution callout",
    ]);
  });

  it("an empty query lists every block, Text first", () => {
    expect(titles("")).toHaveLength(18);
    expect(titles("")[0]).toBe("Text");
  });
});

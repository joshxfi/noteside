import { describe, expect, it } from "vitest";
import { trashNameFor } from "./trash-name";

describe("trashNameFor", () => {
  it("names the Recycle Bin on Windows and the Trash elsewhere", () => {
    expect(trashNameFor("Win32")).toBe("Recycle Bin");
    expect(trashNameFor("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Recycle Bin");
    expect(trashNameFor("MacIntel")).toBe("Trash");
    expect(trashNameFor("Linux x86_64")).toBe("Trash");
    expect(trashNameFor("Darwin")).toBe("Trash");
    expect(trashNameFor("")).toBe("Trash");
  });
});

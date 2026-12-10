import { describe, expect, it } from "vitest";
import { cleanError } from "./errors";

describe("cleanError", () => {
  it("uses an Error's message, not its 'Error: ' string form", () => {
    expect(cleanError(new Error("no such note"))).toBe("no such note");
  });

  it("strips a leading 'Error: ' from a string", () => {
    expect(cleanError("Error: no such note")).toBe("no such note");
  });

  it("strips the backend's own '<word> failed: ' and 'io error: ' prefixes", () => {
    expect(cleanError("rename failed: target exists")).toBe("target exists");
    expect(cleanError("io error: permission denied")).toBe("permission denied");
  });

  it("strips a stack of prefixes", () => {
    expect(cleanError(new Error("rename failed: io error: disk full"))).toBe("disk full");
  });

  it("keeps a colon that is not a known prefix", () => {
    expect(cleanError("not found: work/a.md")).toBe("not found: work/a.md");
    expect(cleanError("permission denied (os error 13)")).toBe("permission denied (os error 13)");
  });

  it("falls back to the raw text when nothing would be left", () => {
    expect(cleanError("save failed:")).toBe("save failed:");
    expect(cleanError("")).toBe("unknown error");
    expect(cleanError(42)).toBe("42");
  });
});

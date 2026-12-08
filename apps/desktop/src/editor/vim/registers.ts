// vim/registers.ts — the single unnamed register. Module-level on purpose
// (yank in one note, paste in another — the old vim global behaved the same).
import type { Slice } from "@tiptap/pm/model";

export type RegisterContent =
  // linewise block units (dd/yy/visual). The whole Slice, open depths kept: a
  // range that starts inside a nested list is open at its start, and its bare
  // content would be a list item with no paragraph — paste fits it instead.
  | { type: "nodes"; slice: Slice }
  | { type: "lines"; text: string } // linewise code-block lines
  | { type: "text"; text: string }; // charwise (x)

let register: RegisterContent | null = null;

export const setRegister = (r: RegisterContent): void => {
  register = r;
};
export const getRegister = (): RegisterContent | null => register;

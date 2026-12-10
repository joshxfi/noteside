import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRASH } from "./trash-name";

type ItemOpts = { id: string; text: string; action: () => void };
type MockItem = { id: string; setText: () => Promise<void>; close: () => Promise<void> };

const menu = vi.hoisted(() => ({
  close: vi.fn(async () => {}),
  create: vi.fn(),
  popup: vi.fn(async () => {}),
  setText: vi.fn(async () => {}),
  itemClose: vi.fn(async () => {}),
  itemNew: vi.fn(),
}));

vi.mock("./use-window-controls", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/menu", () => ({
  Menu: { new: menu.create },
  MenuItem: { new: menu.itemNew },
}));

const noteActions = () => ({
  onOpen: vi.fn(),
  onReveal: vi.fn(),
  onDuplicate: vi.fn(),
  onMove: vi.fn(),
  onRename: vi.fn(),
  onTogglePin: vi.fn(),
  onDelete: vi.fn(),
});

const folderActions = () => ({
  onNewNote: vi.fn(),
  onNewSubfolder: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onCollapseAll: vi.fn(),
  onExpandAll: vi.fn(),
});

/** The options a MenuItem was built with, found by its id. */
const itemOpts = (id: string): ItemOpts => {
  const call = menu.itemNew.mock.calls.find((c) => (c[0] as ItemOpts).id === id);
  if (!call) throw new Error(`no MenuItem built with id ${id}`);
  return call[0] as ItemOpts;
};

describe("native context menus", () => {
  beforeEach(() => {
    menu.close.mockClear();
    menu.create.mockReset();
    menu.popup.mockClear();
    menu.setText.mockClear();
    // mockReset, not mockClear: a test that swaps in a slow close must not
    // leave it behind for the tests after it.
    menu.itemClose.mockReset();
    menu.itemClose.mockImplementation(async () => {});
    menu.itemNew.mockReset();
    menu.create.mockResolvedValue({ close: menu.close, popup: menu.popup });
    menu.itemNew.mockImplementation(async (o: ItemOpts): Promise<MockItem> => ({
      id: o.id,
      setText: menu.setText,
      close: menu.itemClose,
    }));
  });

  // Issue #64: Tauri 2.12 drops an inline item's Rust wrapper right after
  // Menu.new appends it, and the drop removes the item's action channel. The
  // menu shows but no click does anything. Every actionable row must be a
  // retained MenuItem, so nothing handed to Menu.new may carry an action.
  it("passes Menu.new only retained items and separators, never inline actions", async () => {
    const { disposeNativeMenus, showFolderContextMenu, showNoteContextMenu } =
      await import("./native-menu");
    await showNoteContextMenu("a.md", "A", false, noteActions());
    await showFolderContextMenu("work", folderActions());
    expect(menu.create).toHaveBeenCalledTimes(2);
    for (const [opts] of menu.create.mock.calls as [{ items: unknown[] }][]) {
      for (const item of opts.items) {
        expect(item).not.toHaveProperty("action");
        const isRetained = typeof item === "object" && item !== null && "close" in item;
        const isSeparator =
          typeof item === "object" && item !== null && "item" in item && item.item === "Separator";
        expect(isRetained || isSeparator).toBe(true);
      }
    }
    // 7 note rows + 6 folder rows, each its own resource
    expect(menu.itemNew).toHaveBeenCalledTimes(13);
    await disposeNativeMenus();
  });

  it("reuses one menu, disposes it with its items, and builds fresh afterward", async () => {
    const { disposeNativeMenus, showNoteContextMenu } = await import("./native-menu");
    const actions = noteActions();

    await showNoteContextMenu("one.md", "One", false, actions);
    await showNoteContextMenu("two.md", "Two", false, actions);
    expect(menu.create).toHaveBeenCalledOnce();
    expect(menu.itemNew).toHaveBeenCalledTimes(7);
    expect(menu.popup).toHaveBeenCalledTimes(2);

    await disposeNativeMenus();
    expect(menu.close).toHaveBeenCalledOnce();
    expect(menu.itemClose).toHaveBeenCalledTimes(7);

    await showNoteContextMenu("three.md", "Three", false, actions);
    expect(menu.create).toHaveBeenCalledTimes(2);
    await disposeNativeMenus();
    expect(menu.close).toHaveBeenCalledTimes(2);
  });

  it("a rebuild waits for a disposal in flight, so a late close can't drop the new item's action", async () => {
    const { disposeNativeMenus, showNoteContextMenu } = await import("./native-menu");
    await showNoteContextMenu("a.md", "A", false, noteActions());
    const order: string[] = [];
    // a close that takes real time, like an IPC round-trip
    menu.itemClose.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      order.push("close");
    });
    menu.itemNew.mockImplementation(async (o: ItemOpts): Promise<MockItem> => {
      order.push("new");
      return { id: o.id, setText: menu.setText, close: menu.itemClose };
    });

    const disposed = disposeNativeMenus(); // not awaited: the right-click races it
    await showNoteContextMenu("b.md", "B", false, noteActions());
    await disposed;
    expect(order).toEqual([...Array(7).fill("close"), ...Array(7).fill("new")]);
    await disposeNativeMenus();
  });

  it("forgets a failed build so the next right-click retries", async () => {
    const { disposeNativeMenus, showNoteContextMenu } = await import("./native-menu");
    menu.create.mockRejectedValueOnce(new Error("denied"));
    await expect(showNoteContextMenu("a.md", "A", false, noteActions())).rejects.toThrow("denied");
    // the items built for the failed menu are released, not leaked
    expect(menu.itemClose).toHaveBeenCalledTimes(7);

    await showNoteContextMenu("a.md", "A", false, noteActions());
    expect(menu.create).toHaveBeenCalledTimes(2);
    expect(menu.popup).toHaveBeenCalledOnce();
    await disposeNativeMenus();
  });

  it("closes the items that were built when one MenuItem.new fails", async () => {
    const { disposeNativeMenus, showNoteContextMenu } = await import("./native-menu");
    const ok = menu.itemNew.getMockImplementation()!;
    menu.itemNew.mockImplementation(async (o: ItemOpts) => {
      if (o.id === "note-rename") throw new Error("denied");
      return ok(o);
    });
    await expect(showNoteContextMenu("a.md", "A", false, noteActions())).rejects.toThrow("denied");
    expect(menu.create).not.toHaveBeenCalled();
    // the other 6 rows were created, so all 6 are released
    expect(menu.itemClose).toHaveBeenCalledTimes(6);

    menu.itemNew.mockImplementation(ok);
    await showNoteContextMenu("a.md", "A", false, noteActions());
    expect(menu.popup).toHaveBeenCalledOnce();
    await disposeNativeMenus();
  });

  it("retargets the pin item's label per right-clicked note", async () => {
    const { disposeNativeMenus, showNoteContextMenu } = await import("./native-menu");
    const actions = noteActions();

    await showNoteContextMenu("plain.md", "Plain", false, actions);
    expect(menu.setText).toHaveBeenLastCalledWith("Pin");
    await showNoteContextMenu("pinned.md", "Pinned", true, actions);
    expect(menu.setText).toHaveBeenLastCalledWith("Unpin");
    expect(menu.setText).toHaveBeenCalledTimes(2); // only the pin row is retargeted

    // The item's action toggles away from the right-clicked note's current state.
    itemOpts("note-pin").action();
    expect(actions.onTogglePin).toHaveBeenCalledWith("pinned.md", false);

    await disposeNativeMenus();
  });

  it("each note item dispatches its handler for the last right-clicked note", async () => {
    const { disposeNativeMenus, showNoteContextMenu } = await import("./native-menu");
    const actions = noteActions();
    await showNoteContextMenu("a.md", "A", false, actions);
    await showNoteContextMenu("b.md", "B", false, actions);

    itemOpts("note-open").action();
    expect(actions.onOpen).toHaveBeenCalledWith("b.md");
    itemOpts("note-reveal").action();
    expect(actions.onReveal).toHaveBeenCalledWith("b.md");
    itemOpts("note-duplicate").action();
    expect(actions.onDuplicate).toHaveBeenCalledWith("b.md");
    itemOpts("note-move").action();
    expect(actions.onMove).toHaveBeenCalledWith("b.md", "B");
    itemOpts("note-rename").action();
    expect(actions.onRename).toHaveBeenCalledWith("b.md", "B");
    itemOpts("note-delete").action();
    expect(actions.onDelete).toHaveBeenCalledWith("b.md", "B");
    // Delete moves to the OS trash, and the label says which one.
    expect(itemOpts("note-delete").text).toBe(`Move to ${TRASH}`);
    await disposeNativeMenus();
  });

  it("the folder menu is its own retained resource with the folder ops + whole-sidebar folds", async () => {
    const { disposeNativeMenus, showFolderContextMenu, showNoteContextMenu } =
      await import("./native-menu");
    const actions = folderActions();

    await showFolderContextMenu("work", actions);
    await showFolderContextMenu("journal", actions);
    // one folder menu, reused; independent of the note menu
    expect(menu.create).toHaveBeenCalledOnce();
    expect(menu.popup).toHaveBeenCalledTimes(2);
    await showNoteContextMenu("a.md", "A", false, noteActions());
    expect(menu.create).toHaveBeenCalledTimes(2);

    itemOpts("folder-new-note").action();
    expect(actions.onNewNote).toHaveBeenCalledWith("journal"); // the LAST popped folder
    itemOpts("folder-rename").action();
    expect(actions.onRename).toHaveBeenCalledWith("journal");
    itemOpts("folder-delete").action();
    expect(actions.onDelete).toHaveBeenCalledWith("journal");
    expect(itemOpts("folder-delete").text).toBe(`Move folder to ${TRASH}`);
    itemOpts("folder-new-subfolder").action();
    expect(actions.onNewSubfolder).toHaveBeenCalledWith("journal");
    itemOpts("folder-collapse-all").action();
    expect(actions.onCollapseAll).toHaveBeenCalledOnce();
    itemOpts("folder-expand-all").action();
    expect(actions.onExpandAll).toHaveBeenCalledOnce();

    // dispose closes BOTH retained menus and all 13 items
    await disposeNativeMenus();
    expect(menu.close).toHaveBeenCalledTimes(2);
    expect(menu.itemClose).toHaveBeenCalledTimes(13);
  });
});

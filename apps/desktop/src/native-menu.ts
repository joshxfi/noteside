// native-menu.ts holds the sidebar's right-click menus for note rows and folder
// headers. They are real OS context menus built with Tauri's menu API, not a
// themed in-app component. They exist only in the native app: the landing demo
// and the browser build use the themed ContextMenu, so this module does nothing
// outside Tauri. The menu module is imported dynamically so it stays off the web
// bundle's first-paint path, the same way use-app-version imports the app module.
//
// Needs `core:menu:default` in src-tauri/capabilities/default.json — without the
// grant Menu.new()/popup() are silently denied and right-click does nothing (the
// same class of capability gap as the window-destroy bug).
//
// EVERY ACTIONABLE ITEM IS ITS OWN RETAINED `MenuItem` RESOURCE (issue #64).
// Never pass `{ id, text, action }` objects inline to `Menu.new`. Since Tauri
// 2.12, the Rust wrapper's `Drop` removes the item's JS action channel, and an
// inline item's wrapper is a temporary that Rust drops as soon as `Menu.new`
// appends it. The menu still shows, but a click reaches no handler. An item
// built with `MenuItem.new` lives in the webview's resource table until we
// `close()` it, so its channel survives. native-menu.test.ts
// pins that no object passed to `Menu.new` carries an `action`.
import { TRASH } from "./trash-name";
import { isTauri } from "./use-window-controls";

type NativeMenu = import("@tauri-apps/api/menu").Menu;
type NativeItem = import("@tauri-apps/api/menu").MenuItem;

export interface NoteMenuActions {
  onOpen: (id: string) => void;
  onReveal: (id: string) => void;
  onDuplicate: (id: string) => void;
  onMove: (id: string, title: string) => void;
  onRename: (id: string, title: string) => void;
  onTogglePin: (id: string, pinned: boolean) => void;
  onDelete: (id: string, title: string) => void;
}

export interface FolderMenuActions {
  onNewNote: (dir: string) => void;
  onNewSubfolder: (dir: string) => void;
  onRename: (dir: string) => void;
  onDelete: (dir: string) => void;
  /** Whole-sidebar folds (the pointer path to :foldall / :unfoldall). */
  onCollapseAll: () => void;
  onExpandAll: () => void;
}

/** One row of a menu: an actionable item, or a separator line. */
type ItemSpec = { id: string; text: string; action: () => void } | "separator";

/** A menu plus the item resources it shows. Disposal closes all of them. */
interface Retained {
  menu: NativeMenu;
  items: NativeItem[];
}

/** Build each actionable item as a retained resource, then the menu over them.
 *  The items are created in parallel so the first popup costs one round of IPC,
 *  not one per row. */
async function buildMenu(specs: ItemSpec[]): Promise<Retained> {
  // Tauri keys action channels by item id. A close still running from a
  // disposal would remove the channel of a new item that reuses its id.
  await disposal;
  const { Menu, MenuItem } = await import("@tauri-apps/api/menu");
  const settled = await Promise.allSettled(
    specs.map((spec) => (spec === "separator" ? null : MenuItem.new({ ...spec }))),
  );
  const built = settled.map((r) => (r.status === "fulfilled" ? r.value : null));
  const items = built.filter((item): item is NativeItem => item !== null);
  const failed = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed) {
    // Release the items that were created, or each retry leaks another set.
    await closeAll(items);
    throw failed.reason;
  }
  try {
    const menu = await Menu.new({
      items: built.map((item) => item ?? { item: "Separator" as const }),
    });
    return { menu, items };
  } catch (e) {
    await closeAll(items);
    throw e;
  }
}

async function closeAll(resources: { close: () => Promise<void> }[]): Promise<void> {
  for (const resource of resources) {
    try {
      await resource.close();
    } catch {
      // Window teardown may have already dropped the resource table.
    }
  }
}

/** Cache a lazily built menu. A failed build is forgotten so the next
 *  right-click retries instead of failing forever. */
function cached(
  get: () => Promise<Retained> | null,
  set: (p: Promise<Retained> | null) => void,
  build: () => Promise<Retained>,
): Promise<Retained> {
  const current = get();
  if (current) return current;
  const next = build().catch((e: unknown) => {
    if (get() === next) set(null);
    throw e;
  });
  set(next);
  return next;
}

interface MenuContext {
  id: string;
  title: string;
  pinned: boolean;
  actions: NoteMenuActions;
}

let activeContext: MenuContext | null = null;
/** The last disposal. Builds wait for it, see buildMenu. */
let disposal: Promise<void> = Promise.resolve();
let noteMenuPromise: Promise<Retained> | null = null;

const PIN_ID = "note-pin";

function noteMenu(): Promise<Retained> {
  const withNote = (run: (context: MenuContext) => void) => () => {
    const context = activeContext;
    if (context) run(context);
  };
  return cached(
    () => noteMenuPromise,
    (p) => (noteMenuPromise = p),
    () =>
      buildMenu([
        { id: "note-open", text: "Open", action: withNote((c) => c.actions.onOpen(c.id)) },
        // The one label that depends on the right-clicked row. Each popup
        // retargets it with setText instead of rebuilding the menu.
        {
          id: PIN_ID,
          text: "Pin",
          action: withNote((c) => c.actions.onTogglePin(c.id, !c.pinned)),
        },
        {
          id: "note-reveal",
          text: revealLabel(),
          action: withNote((c) => c.actions.onReveal(c.id)),
        },
        {
          id: "note-duplicate",
          text: "Duplicate",
          action: withNote((c) => c.actions.onDuplicate(c.id)),
        },
        {
          id: "note-move",
          text: "Move to folder…",
          action: withNote((c) => c.actions.onMove(c.id, c.title)),
        },
        {
          id: "note-rename",
          text: "Rename…",
          action: withNote((c) => c.actions.onRename(c.id, c.title)),
        },
        "separator",
        // The label is fixed for the session (the platform can't change), so
        // it is set at build time; only the Pin row needs setText.
        {
          id: "note-delete",
          text: `Move to ${TRASH}`,
          action: withNote((c) => c.actions.onDelete(c.id, c.title)),
        },
      ]),
  );
}

// The OS-appropriate label for "reveal the file in the system file manager".
function revealLabel(): string {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Mac|iPhone|iPad/i.test(ua)) return "Reveal in Finder";
  if (/Win/i.test(ua)) return "Reveal in File Explorer";
  return "Open Containing Folder";
}

/** Where a menu opens, in CSS pixels relative to the window. A right-click
 *  passes the pointer; the ContextMenu key and Shift-F10 pass the row's corner,
 *  which a position-less popup() would ignore in favour of the mouse. */
export type MenuAt = { x: number; y: number };

async function popupAt(at: MenuAt | undefined) {
  if (!at) return undefined;
  const { LogicalPosition } = await import("@tauri-apps/api/dpi");
  return new LogicalPosition(at.x, at.y);
}

/** Pop up the native note menu at `at` (else at the cursor). Resolves once
 *  shown; the item `action`s fire later when the user picks one. */
export async function showNoteContextMenu(
  id: string,
  title: string,
  pinned: boolean,
  actions: NoteMenuActions,
  at?: MenuAt,
): Promise<void> {
  if (!isTauri()) return;
  activeContext = { id, title, pinned, actions };
  const { menu, items } = await noteMenu();
  await items.find((item) => item.id === PIN_ID)?.setText(pinned ? "Unpin" : "Pin");
  await menu.popup(await popupAt(at));
}

// The folder header's menu. It is a second lazily built retained menu with the
// note menu's lifecycle: built once, reused per popup, closed on disposal. It
// needs no capability beyond `core:menu:default`.
interface FolderMenuContext {
  dir: string;
  actions: FolderMenuActions;
}

let activeFolderContext: FolderMenuContext | null = null;
let folderMenuPromise: Promise<Retained> | null = null;

function folderMenu(): Promise<Retained> {
  const withFolder = (run: (context: FolderMenuContext) => void) => () => {
    const context = activeFolderContext;
    if (context) run(context);
  };
  return cached(
    () => folderMenuPromise,
    (p) => (folderMenuPromise = p),
    () =>
      buildMenu([
        {
          id: "folder-new-note",
          text: "New note here",
          action: withFolder((c) => c.actions.onNewNote(c.dir)),
        },
        {
          id: "folder-new-subfolder",
          text: "New subfolder…",
          action: withFolder((c) => c.actions.onNewSubfolder(c.dir)),
        },
        {
          id: "folder-rename",
          text: "Rename folder…",
          action: withFolder((c) => c.actions.onRename(c.dir)),
        },
        "separator",
        {
          id: "folder-collapse-all",
          text: "Collapse all",
          action: withFolder((c) => c.actions.onCollapseAll()),
        },
        {
          id: "folder-expand-all",
          text: "Expand all",
          action: withFolder((c) => c.actions.onExpandAll()),
        },
        "separator",
        {
          id: "folder-delete",
          text: `Move folder to ${TRASH}`,
          action: withFolder((c) => c.actions.onDelete(c.dir)),
        },
      ]),
  );
}

/** Pop up the native folder menu at `at` (else at the cursor). */
export async function showFolderContextMenu(
  dir: string,
  actions: FolderMenuActions,
  at?: MenuAt,
): Promise<void> {
  if (!isTauri()) return;
  activeFolderContext = { dir, actions };
  const { menu } = await folderMenu();
  await menu.popup(await popupAt(at));
}

/** Release the reusable native resources during app teardown/HMR. Each menu is
 *  closed before its items, so no item loses its action while a live menu can
 *  still show it. */
export function disposeNativeMenus(): Promise<void> {
  activeContext = null;
  activeFolderContext = null;
  const pending = [noteMenuPromise, folderMenuPromise];
  noteMenuPromise = null;
  folderMenuPromise = null;
  const previous = disposal;
  disposal = (async () => {
    await previous;
    for (const p of pending) {
      if (!p) continue;
      let retained: Retained;
      try {
        retained = await p;
      } catch {
        continue; // the build failed, so there is nothing to release
      }
      await closeAll([retained.menu]);
      await closeAll(retained.items);
    }
  })();
  return disposal;
}

---
name: native-test
description: Build and open the real Noteside desktop app for manual testing, and list the checks that only the native app can show. Use when asked to run, test or try the desktop app, when a change touches native behaviour, or when `pnpm dev:desktop` exits right after launching.
---

# Native test

The e2e suite drives the web build with a mock backend. It never touches the Tauri shell, the real filesystem, native menus or the OS. Anything in that list needs the real app.

## One Noteside at a time

Noteside uses Tauri's single-instance plugin. A second copy connects to `/tmp/app_noteside_desktop_si.sock`, focuses the copy that is already running, and exits with code 0. It prints nothing. So `pnpm dev:desktop` can build, print `Running target/debug/noteside` and then quit. That means another Noteside is open: the installed app, a bundle you built, or another dev run.

```bash
lsof /tmp/app_noteside_desktop_si.sock   # names the process that holds it
pgrep -fl "Noteside.app|debug/noteside"
```

Ask the user before quitting a copy you didn't start, since it may be their installed app with unsaved work.

## Run it

**As a desktop app.** Use this when the user wants to test it the way they'd use it:

```bash
cd apps/desktop
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/noteside.key)"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(security find-generic-password -s 'noteside tauri updater key password' -w)"
pnpm tauri build --bundles app       # about 1 to 2 minutes
open src-tauri/target/release/bundle/macos/Noteside.app
```

The build also writes the signed updater bundle, so it fails at the end without the updater key. On a machine without the key, add `--config '{"bundle":{"createUpdaterArtifacts":false}}'` instead.

The bundle is a release build with an ad hoc signature. Its version is the last released one, because only the Release workflow raises the version. It opens the user's real notebooks.

**With live reload.** Use this while iterating. Run it in a terminal tab the user can see, not a background shell (see the Herdr and Rex rules in the user's instructions):

```bash
pnpm dev:desktop
```

Frontend edits reload in place. A Rust edit rebuilds and relaunches the app.

## What only the native app shows

Give the user the items that fit the change. Ask them to test in a throwaway notebook when something deletes or moves files.

- **Trash.** Deleting a note or folder moves it to the Trash. Check whether Finder offers "Put Back" (the macOS path uses NSFileManager). A drive without a Trash, such as a network share or some USB drives, gets the "delete permanently?" dialog.
- **Native menus.** A sidebar row's and a folder header's right-click menu, opened by right-click, the Menu key and Shift-F10. Every item has to run. Issue #64 was a menu whose clicks reached no handler.
- **Window.** The title reads "note · notebook". The close button works. The JS close handler needs `core:window:allow-destroy`, and the v1.3.0 bug was a dead close button.
- **Theme.** The System theme follows a switch of the macOS light or dark setting while the app is open.
- **WebKit keys.** Cmd-Shift-E (sidebar), Cmd-Alt-F (replace), Alt-C/W/R in the find bar, and vim keys that need Shift (`d$`, `ci"`). Playwright sends no modifier keydown, so these can pass e2e and still break for real.
- **Drag and drop.** Dragging a note onto a folder or another note. It depends on `dragDropEnabled: false` in `tauri.conf.json`.
- **Spellcheck, external links and reveal in Finder.**
- **Files changed outside the app.** Edit or rename a note in another editor while it is open, and check that the sidebar and the buffer follow.

Linux (WebKitGTK) and Windows (WebView2) need their own machines. Say which platforms were and weren't checked.

## Clean up

Quit the app with Cmd-Q, and close any terminal tab you opened for it unless the user is still using it.

---
name: e2e
description: Run Noteside's Playwright e2e suite locally and tell a flaky spec from a real failure. Use when running, writing or fixing e2e specs in apps/desktop/e2e, or when CI's Playwright job fails.
---

# e2e

The specs in `apps/desktop/e2e` drive the desktop web build on port 1420 with the mock backend, in Chromium and in WebKit. WebKit stands in for the macOS webview, which catches most selection bugs early.

## Run

```bash
cd apps/desktop
lsof -i :1420                       # nothing should hold the port
CI=1 ./node_modules/.bin/playwright test e2e/find-note.spec.ts --reporter=line --retries=0
CI=1 ./node_modules/.bin/playwright test --reporter=line --retries=0    # full suite, about 1 to 2 minutes
```

- **Always set `CI=1`.** Without it Playwright reuses any server already on port 1420. That can be another worktree's dev server, so the specs test the wrong code. With `CI=1` it builds the app, serves the build with `vite preview` as CI does, and fails if the port is taken.
- **Run one suite at a time.** Two runs fight over port 1420 and the machine's CPU, and timing-sensitive specs fail under the load.
- **Stop your own dev server on port 1420 first**, including a Vite you started for browser checks.
- `--retries=0` shows flakes instead of hiding them. Use `--project=chromium` or `--project=webkit` to run one engine.
- If the browsers are missing: `./node_modules/.bin/playwright install chromium webkit`.

## Flaky or real

```bash
CI=1 ./node_modules/.bin/playwright test e2e/<spec>.ts --project=<engine> --repeat-each=5 --retries=0 --reporter=line
```

If the spec passes alone but failed in the full run, it is timing-sensitive. Fix the spec's wait, not the product, unless the repeat run also fails. Common causes:

- **Typing a new note's title too early.** Call `titleReady(page)` from `fixtures.ts` first. The h1 renders before the editor selects it.
- **Acting on a selection ProseMirror hasn't seen yet.** After a click or Shift-arrow, wait for the status bar's line:col readout (`.av-stat` nth 1) to show the new position. After typing, wait for the readout too, or the next keys can land first. See `find-note.spec.ts`.
- **Shifted keys.** `page.keyboard.press("$")` sends no Shift keydown, but a real keyboard does. Specs that test key sequences use `keyboard.down("Shift")`.
- **WebKit's synthetic double-click** selects nothing.

## macOS and Linux differ

Local runs are on macOS, and CI runs on Linux. A spec that passes here can still fail in CI.

- **Tab order.** WebKit on macOS skips buttons on Tab unless the system's keyboard navigation setting is on. Linux WebKit tabs through buttons as Chromium does. Check the platform as well as the engine: `await page.evaluate(() => /Mac/.test(navigator.platform))`. See `replace.spec.ts`.
- **Drag and drop** specs run in Chromium only, because WebKit's synthetic drag events are unreliable.

When CI's Playwright job fails, read the failing spec and line first:

```bash
gh run view <run-id> --log-failed | grep -E "\) \[|Error:|Expected|Received|> [0-9]+ \|"
```

## When a spec changes

UI changes such as settings rows, picker markup or chords have to update the specs in the same commit. CI runs the whole suite on every PR that touches the desktop web app, as seven jobs: Chromium in two shards and WebKit in five. A failed job uploads its HTML report as `playwright-report-<engine>-<shard>`. To run one CI shard locally: `CI=1 ./node_modules/.bin/playwright test --project=webkit --shard=2/5`.

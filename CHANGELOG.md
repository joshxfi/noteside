## [1.12.0](https://github.com/joshxfi/noteside/compare/v1.11.0...v1.12.0) (2026-12-11)

### Features

* tile lockup, notebook-first sidebar and a quieter titlebar ([#83](https://github.com/joshxfi/noteside/issues/83)) ([2a4df0d](https://github.com/joshxfi/noteside/commit/2a4df0d558ae676d2f33e040644ac261fa368cbc))

## [1.11.0](https://github.com/joshxfi/noteside/compare/v1.10.0...v1.11.0) (2026-12-11)

### Features

* install updates from inside the app ([b9dd80c](https://github.com/joshxfi/noteside/commit/b9dd80c02e977b108a266fbdd9043626112ead07))

## [1.10.0](https://github.com/joshxfi/noteside/compare/v1.9.0...v1.10.0) (2026-12-11)

### Features

* rebrand with a plum palette, geist interface font and new mark ([#81](https://github.com/joshxfi/noteside/issues/81)) ([68e06a5](https://github.com/joshxfi/noteside/commit/68e06a5d6fa731dc85daced7d5cff67727bd1d2e))

### Documentation

* add release, native-test and e2e agent skills ([8abbdac](https://github.com/joshxfi/noteside/commit/8abbdac86fc4e280b59212ed583cdaf615f029e0))
* note platform e2e, release and single-instance gotchas in agents.md ([788a0e3](https://github.com/joshxfi/noteside/commit/788a0e344a3bfaccff371563b1ee79c1e4c23cac))

## [1.9.0](https://github.com/joshxfi/noteside/compare/v1.8.3...v1.9.0) (2026-12-10)

### Features

* **desktop:** switch to tabler icons and run a usability pass ([#78](https://github.com/joshxfi/noteside/issues/78)) ([5bf0012](https://github.com/joshxfi/noteside/commit/5bf0012b41aaf568bc7fc1beb9fe325993918ec8))

### Documentation

* drop the macos quarantine steps for signed builds ([0dc4165](https://github.com/joshxfi/noteside/commit/0dc4165031d285b9446488f28c32295e0ac9577d))

## [1.8.3](https://github.com/joshxfi/noteside/compare/v1.8.2...v1.8.3) (2026-12-09)

### Bug Fixes

* **app:** refuse note opens while a notebook switch is in flight ([5730af6](https://github.com/joshxfi/noteside/commit/5730af62ff02694fdea34dcdefd7615642f76f69))
* **deps:** resolve patched zod and seroval in the lockfile ([11dd262](https://github.com/joshxfi/noteside/commit/11dd2621561a7cb8712ab30704d0d53f9c17b245))
* **desktop:** keep native menu item actions alive ([a83931d](https://github.com/joshxfi/noteside/commit/a83931d66bb6d17db0f5628564028f8cf53e2d58))
* **desktop:** release built menu items when one item fails ([50b473d](https://github.com/joshxfi/noteside/commit/50b473d86086f741dc4e976013a9dcbee0aab7a3))
* **docs:** handle optional frontmatter titles from fumadocs 16.20 ([8736a90](https://github.com/joshxfi/noteside/commit/8736a90dc46f7b23769dbfc3dc1af9c599c0a1c0))
* **editor:** escape every unescaped pipe in table cells ([71b202e](https://github.com/joshxfi/noteside/commit/71b202ef9a67d62d64ab96c60f494d810e61bb91))
* **editor:** escape paragraph text that would reopen as a block ([810a33e](https://github.com/joshxfi/noteside/commit/810a33e6f76dc6ec795b44a3c6783a8cc562a315))
* **editor:** fence code blocks longer than any backtick run inside ([47c21a9](https://github.com/joshxfi/noteside/commit/47c21a94161c304d68f13eec2801689e961bd700))
* **editor:** keep code span fences and link destinations on save ([82d269b](https://github.com/joshxfi/noteside/commit/82d269b0f752fa15dce83aadbc744584428e7f10))
* **editor:** keep empty ordered list items on save ([ae3c885](https://github.com/joshxfi/noteside/commit/ae3c88539d3145558b1dbaa835831bf3df5bf9ab))
* **editor:** keep gfm footnotes on save ([827bdbc](https://github.com/joshxfi/noteside/commit/827bdbcde2469d3a765f36f5bf49a2ffe628f631))
* **editor:** keep reference definitions on save ([819b7bd](https://github.com/joshxfi/noteside/commit/819b7bd6fe397b419b43a49f127088ea6e143e58))
* **editor:** keep table cells past the header width ([a55e808](https://github.com/joshxfi/noteside/commit/a55e8081e6a4285c00666edad66d31614ec5d7f9))
* **editor:** keep the link around linked images on save ([b62c5ac](https://github.com/joshxfi/noteside/commit/b62c5acdebed0dfdc2954c9e04c3d1daa4026f48))
* **editor:** read prices as text, not inline math ([049a017](https://github.com/joshxfi/noteside/commit/049a0171f259b3b64c185b04c4b9078ca15d05b9))
* **editor:** stop decoding typed entity text at a line start twice ([91323da](https://github.com/joshxfi/noteside/commit/91323da1af2f459ca674121a383f7da7cf2c9bb8))
* **editor:** trim inline math latex so edited math reopens as math ([ed61a78](https://github.com/joshxfi/noteside/commit/ed61a78d54ae6cd417a81a12d0f766f97963b228))
* **mock:** keep frontmatter keys when the block ends the file ([c85a67a](https://github.com/joshxfi/noteside/commit/c85a67a877c23230cc4e7ad5b5113420f99e0fe1))
* **notebook:** cap title slugs at 80 bytes ([6caa0f8](https://github.com/joshxfi/noteside/commit/6caa0f8d7bb8718a504203dc6b31a3d8efd0c2f0))
* **notebook:** name save temp files independently of the note ([f0c86c7](https://github.com/joshxfi/noteside/commit/f0c86c74b1b7e187a92a19716be9957282a993c3))
* **session:** drop a watcher read that predates a newer save ([0c244fc](https://github.com/joshxfi/noteside/commit/0c244fc56dd30120db72d1df9fb165f5849dac91))
* **session:** hold the autosave pause until the next note opens ([6d04e5d](https://github.com/joshxfi/noteside/commit/6d04e5dba87323b8ccae2c0268d69dfcff410049))
* **session:** keep the held note's edit across the config overlay ([a313b86](https://github.com/joshxfi/noteside/commit/a313b86ec5934131ef4606ec1b4c05613f900bfc))
* **session:** resolve a queued save's path when it runs ([c079742](https://github.com/joshxfi/noteside/commit/c0797429f3fa4f703ed79edba287e8545873b5ba))
* **session:** save an undo that lands while an autosave is in flight ([e9e2aaa](https://github.com/joshxfi/noteside/commit/e9e2aaac8688c33c52edfbc406345b7e5ebbd3ad))
* **session:** skip the reformat write when undo returns to the opened text ([f65a285](https://github.com/joshxfi/noteside/commit/f65a2857b3c4d7eddeb65193a0f1abac903bfc45))
* **vim:** clear only table rows when a change runs past the table ([406fbac](https://github.com/joshxfi/noteside/commit/406fbac1e43c1ad96460214809e8d7dbc4b2ea5e))
* **vim:** keep a nested yank's structure so paste stays valid ([fee17a4](https://github.com/joshxfi/noteside/commit/fee17a416a8775c08149adadc224ff04aa0e714d))
* **vim:** move and edit by code point, never half a surrogate pair ([1a69a8e](https://github.com/joshxfi/noteside/commit/1a69a8e596cf81549c00dab4c4df17312e5454e6))
* **vim:** resolve the empty first line of a code block to itself ([56f9a7a](https://github.com/joshxfi/noteside/commit/56f9a7a42bd7e3444ed1ba80e3c91d1b269472a0))
* **vim:** stop charwise edits on a selected leaf reaching the next line ([acac86a](https://github.com/joshxfi/noteside/commit/acac86a266f874715dd1fb41402fb0554de3d3dd))

### Documentation

* **agents:** commit turbo's managed agent rules block ([e7593bd](https://github.com/joshxfi/noteside/commit/e7593bd9f58e8204729ade3299fc0394c637cb16))
* **agents:** record the save-fidelity and write-queue invariants ([189cf84](https://github.com/joshxfi/noteside/commit/189cf84a9d5b1c6616459d0e3228fed005f60320))

## [1.8.2](https://github.com/joshxfi/noteside/compare/v1.8.1...v1.8.2) (2026-10-01)

### Bug Fixes

* **editor:** open notes whose blockquote continues into a lettered list ([804beb4](https://github.com/joshxfi/noteside/commit/804beb4548770e89965fd467a2bdf676beeffb1c))

### Performance

* **editor:** highlight code blocks incrementally and coalesce grammar refreshes ([ba5b1d5](https://github.com/joshxfi/noteside/commit/ba5b1d554ef732358dd07abcfcf503b5b0ca9e8a))
* **editor:** parse long notes in linear time and stop tokenizers piling up across opens ([2bffbfb](https://github.com/joshxfi/noteside/commit/2bffbfb32d042b88baa454c80c1d113d47f63965))
* **editor:** stop redrawing the whole note on editor mount and unmount ([169869e](https://github.com/joshxfi/noteside/commit/169869eca390fae240338a582fb8e2d9267c13b4))
* **sidebar:** keep the virtualized list's scroll extent so far jumps land in one frame ([aa67573](https://github.com/joshxfi/noteside/commit/aa67573ec7041529705732fc5bac5f6d3854410a))

### Documentation

* **agents:** record the editor and sidebar performance invariants ([0eb914a](https://github.com/joshxfi/noteside/commit/0eb914a7413f1ff55315f24031ffbb794a0ac51d))

## [1.8.1](https://github.com/joshxfi/noteside/compare/v1.8.0...v1.8.1) (2026-09-22)

### Bug Fixes

* **autosave:** a throwing serialize thunk toasts "save failed" instead of poisoning flush() ([fe70504](https://github.com/joshxfi/noteside/commit/fe70504af5a64a381b3091778db94657e29e51d3))
* **boot:** the pre-paint theme script only writes the 11 known vars with validated values ([afd42a3](https://github.com/joshxfi/noteside/commit/afd42a31da4c28836a2ac8ab58fb449bded0b5f6))
* **delete:** pause the held note's autosave and forget it in the session, so deleting under the config overlay can't resurrect the file ([d5be136](https://github.com/joshxfi/noteside/commit/d5be13657df531c2c35deec652f74874d5c877a6))
* **docs:** theme count, the undocumented tab-width setting, and the 50k search-speed overclaim ([7df42d5](https://github.com/joshxfi/noteside/commit/7df42d59653a7dc2345ed9ecb9b46611b252a079))
* **editor:** mount-stable dispatchCommand and extensions — the retire-by-identity handshake matches again and useEditor stops re-applying options per caret move ([5817a59](https://github.com/joshxfi/noteside/commit/5817a597d9bddef68b6b00c884540c013344630e))
* **folders:** the delete confirmation counts every file and subfolder remove_dir_all will take, not just indexed notes ([526af4c](https://github.com/joshxfi/noteside/commit/526af4c8c9ec227f1ed06491c8e6c8b7487a41db))
* **notebook:** surface a failed watcher start or asset-scope grant as an error toast instead of a hidden eprintln ([52028c2](https://github.com/joshxfi/noteside/commit/52028c2c345f6b4c966bc25d2fc1500fb806646a))
* **rust:** route every notebook lock through a poison-tolerant helper so one panic can't wedge every later command ([6d52d88](https://github.com/joshxfi/noteside/commit/6d52d88787bbd7850f1df9a8396da8139d1d4f9d))
* **scan:** skip filenames the id can't round-trip on Unix and cap note reads at 16 MiB ([888cb66](https://github.com/joshxfi/noteside/commit/888cb66be6768b6a7e67a1e955b719097bab30e5))
* serialize the notebook-recents store writes and toast their failures; a lazy grammar load notifies every waiting editor ([4ac7c85](https://github.com/joshxfi/noteside/commit/4ac7c85d0e9f5888923e4a19c37a72704160cd07))
* **session:** reconcile the note held under the config overlay so :q can't reseed stale text and autosave it over an external edit ([5147975](https://github.com/joshxfi/noteside/commit/5147975987b2ca2ae9d2acb9245280eecbd760a9))
* **settings:** cursor and cursor-blink are accepted-but-inert like live-preview — no longer serialized, shown in Settings, or documented as working ([7596cf3](https://github.com/joshxfi/noteside/commit/7596cf3dfebb32cf7e80fa6253f5a4f11055944e))
* **sidebar:** a drag survives leaving the list — dragleave hides the affordances but keeps the source until drop/dragend ([e73e7e8](https://github.com/joshxfi/noteside/commit/e73e7e81ffb3db4e2debb6d5ce5ccad23f5c2cd9))
* **vim:** sync DOM selection when entering insert mode on an emptied textblock ([e23779c](https://github.com/joshxfi/noteside/commit/e23779cf59099c9c98bf0384151c3d5c0ca41275)), closes [#31](https://github.com/joshxfi/noteside/issues/31) [#31](https://github.com/joshxfi/noteside/issues/31)
* **vim:** Tab and Shift-Tab nest and unnest a list item in normal mode, o/O open a sibling of an empty list item, and a deferred caret reassert no longer overtakes later keys ([f33a507](https://github.com/joshxfi/noteside/commit/f33a507673061718e8938500e11fde6695a31ad2))
* **watcher:** fence watcher-driven list/folder refreshes on the notebook generation, like every mutating op ([047bbd4](https://github.com/joshxfi/noteside/commit/047bbd4e1b2ad65da3d2b9491ffa391710392744))

### Performance

* **rust:** run the read commands on the async runtime and clone list_notes outside the lock ([5edafb5](https://github.com/joshxfi/noteside/commit/5edafb54f1b87566aad13b1fd42848dccd610051))

### Refactors

* **mock:** derive the frontmatter boundary from markdown.ts's frontmatterEndLine instead of a third copy ([aa16c48](https://github.com/joshxfi/noteside/commit/aa16c481519d15254df23af708ad50cda944e747))
* move metaOrder/insertMeta/sameMetaList/relTime from app.tsx into note-groups.ts and unit-test them ([49f280e](https://github.com/joshxfi/noteside/commit/49f280e9aca3069126e90ef90276caf3d4e94e14))

### Documentation

* **agents:** landing is a TanStack Router SPA with /changelog and client-side canonical; vim text objects include ap; sidebar virtualizes above 100 rows ([c62bc3f](https://github.com/joshxfi/noteside/commit/c62bc3f52ade4ca07126d0cb3cc14c95ae7859d1))
* **contributing:** playwright install, running one test, the release-age gate ([92bfd70](https://github.com/joshxfi/noteside/commit/92bfd709a13f165a97dd0b82ae072a22eca0e72e))
* **og:** retag the landing card with the Markdown-first line, no em dash ([247c1ee](https://github.com/joshxfi/noteside/commit/247c1eef85f35d9f281b056eb90cad07295e01be))
* unslop the README, landing, and docs copy; drop the Notion comparison ([26c3036](https://github.com/joshxfi/noteside/commit/26c30363d109990b8aad2d970acfb101f279bfec))

## [1.8.0](https://github.com/joshxfi/noteside/compare/v1.7.1...v1.8.0) (2026-09-06)

### Features

* editor UX — find bar, slash menu, hover grip, link follow, grep goto mapping ([3912398](https://github.com/joshxfi/noteside/commit/3912398f4d8bc94ed2043682bd5a3a662070de97))
* folders — organize notes into subdirectories with collapsible sidebar groups, move picker, and drag-and-drop ([8ecde33](https://github.com/joshxfi/noteside/commit/8ecde33047317844ee21f66427d98b637faa59e2))
* folders-first sidebar with legible headers, active-folder cue, indented members, collapse/expand all, notebook-name subline; drag-and-drop confirms a move onto a folder and groups two notes into a new folder when dropped onto a note ([f032c71](https://github.com/joshxfi/noteside/commit/f032c719bc07e212791fd02cb241001896197264))
* replace the CodeMirror editor core with a Tiptap v3 block editor skeleton ([4727493](https://github.com/joshxfi/noteside/commit/4727493b2abe1605b1a7d84302592c0f31583be1))
* rich blocks — tables, task lists, KaTeX math, lowlight code, images, callouts ([2a28e97](https://github.com/joshxfi/noteside/commit/2a28e973959b54683cf429597b5f5e04b22e31ea))
* round-trip hardening — vector suite, html-block passthrough, pin flow specs ([1d66fe0](https://github.com/joshxfi/noteside/commit/1d66fe0f754a1997b3eb755467e9e78929a1dded))
* table row/column commands + floating toolbar; follow URLs from the caret's trailing edge ([4e216c1](https://github.com/joshxfi/noteside/commit/4e216c11b20497f6397961f1ed8591c2a6eca4e7))
* **themes:** 20 more schemes — every family that has a usable counterpart upstream now ships both polarities (GitHub, Ayu, Flexoki, Edge, Gruvbox Material, Neovim, Primer, Oxocarbon, Nord, Tomorrow, PaperColor, Selenized), plus Horizon's warm accents (the catalog was hue 150–269 only), Catppuccin Frappé and Sakura; 31 → 51 (30 dark / 21 light) ([55dddf9](https://github.com/joshxfi/noteside/commit/55dddf97f35daf4776680b9db15c81615961dccf))
* vim subset — modal navigation, line editing, ex bar, escMap, nav extras ([d42d6a6](https://github.com/joshxfi/noteside/commit/d42d6a6a290907818620ecc650fe5149e1e52c74))
* **vim:** operators with any motion or text object (cw/ciw/di"/d3j/dG), charwise visual, . repeat, r ~ J >> << zz %, normal-mode cursor clamp, Backspace/Enter/Delete as vim keys, one-undo insert sessions, showcmd; exec made state-pure and node-tested ([e78887a](https://github.com/joshxfi/noteside/commit/e78887aa270461b27ba4770cb067959e105fc648))
* walking skeleton — session flows, config textarea, chords, block CSS, markdown-io ([6da1016](https://github.com/joshxfi/noteside/commit/6da1016afd8881c261a13c2f0ec7cfa6febbdbea))

### Bug Fixes

* asset protocol scope is empty — open_notebook grants the opened folder at runtime ([90fd9d9](https://github.com/joshxfi/noteside/commit/90fd9d97af932b8698d4f8e05ad8197b108a59c3))
* deterministic follow spec (doc-end caret, focus guard, open poll) ([eb16317](https://github.com/joshxfi/noteside/commit/eb163177f40fe30d8ccb55f0598a6613512c0081))
* **editor:** vim looks through modifier keydowns (d$ dG ci" fA 5G broke in a real browser — Playwright never fires keydown(Shift)), / n N * park the cursor on the match in normal mode instead of entering visual, Esc closes the slash menu with insert mode, Tab on an un-nestable list item is a no-op; incremental search highlights (31ms→0.07ms/keystroke [@10k](https://github.com/10k) lines with a persisting query), hover grip skips same-block re-measure and hides on scroll, find bar bails on unchanged counts ([404d17a](https://github.com/joshxfi/noteside/commit/404d17a9272327d2b175b1144f6cc5f674e3dc1a))
* folders hardening — on-disk folder spelling, notebook-switch fence, held-buffer id migration; new note in current folder, New folder button, root drop zone, :fold ([9a60511](https://github.com/joshxfi/noteside/commit/9a60511daec3099f9aedd62e8140e075aaac43f7))
* k moves up from an empty block — bias boundary probes by the motion direction ([65f0c15](https://github.com/joshxfi/noteside/commit/65f0c1546b8a51868d708dd030f086ead269a01a))
* pickers re-seed the pointer-motion guard when their rows remount — No/Esc from a confirm or create view no longer hands Enter to the row under the cursor ([a337921](https://github.com/joshxfi/noteside/commit/a33792133bc9e37ab2df76e7628086e847a8cf64))
* **sidebar:** keep the scroll position across folder toggles — the active-row scroll keys on the open note's id, not its row index (a collapse above it shifted the index and re-scrolled the list to the note on every click); e2e pins scrollTop ([88a6603](https://github.com/joshxfi/noteside/commit/88a66035a530fe98229f0c93571525f6e10153c4))
* Tab in a table navigates cells and grows a row past the last cell ([d366142](https://github.com/joshxfi/noteside/commit/d3661425ba9b23a5d657c03cc18795e5effafcd5))
* **themes:** tertiary ink is derived, not a raw slot — base03 is a syntax comment color that vanished as UI text on a third of the catalog (Flexoki Light 1.55, Nord Light 1.61), so it is now deepened toward the body ink by the smallest blend clearing a 2.2 contrast floor; replaces the base04 fallback, which barely moved on Catppuccin and overshot Nord to 9.25 ([629af8a](https://github.com/joshxfi/noteside/commit/629af8ae555732d77bbf894b5e14e0299222d619))
* turn off Tauri's dragDropEnabled so HTML5 drag-and-drop reaches the webview in the native app (macOS/Windows) ([d89a633](https://github.com/joshxfi/noteside/commit/d89a6335c8cbf41338b650bbdd53e1def92927f5))
* vertical motion probes reject positions against the motion direction ([1af7926](https://github.com/joshxfi/noteside/commit/1af7926e7066aa69bdb34cb6a9d57b96f2a0179c))

### Polish

* **sidebar:** drop the folder count pill, the empty-folder placeholder row, and the active-row accent bar — an expanded empty folder is just its header with the chevron down; README screenshots regenerated ([716dba9](https://github.com/joshxfi/noteside/commit/716dba9d14fc264c004f1d3d0bfb1ccb17f8100c))
* **sidebar:** drop the nested-note guide line — indentation alone carries the hierarchy, so the vertical rule no longer meets the group/root hairline at a broken corner; README screenshots regenerated ([ec074d1](https://github.com/joshxfi/noteside/commit/ec074d1c59229abb17ff3f8e2099fd8c53028f91))

### Refactors

* write latest-value refs from effects and derive status-bar, About-row, and finder-preview state at render instead of syncing it in effects ([eb8100d](https://github.com/joshxfi/noteside/commit/eb8100da6170a4bc4cdf7f8724e340b6fa7b51d6))

### Documentation

* AGENTS.md reflects the runtime asset-scope grant ([f7cacc3](https://github.com/joshxfi/noteside/commit/f7cacc3b79fcbd29f5a6bb4050aa805f2659cc3f))
* rewrite for the block editor and folders — Editor and Folders pages replace Live preview, keybindings regenerated from the command table, README and landing refreshed with new screenshots ([92d7f74](https://github.com/joshxfi/noteside/commit/92d7f74f58932a99c5a366e3bdf3be76e1c53158))
* the theme catalog is 53 — refresh the counts in the docs index and configuration page, note that most families now ship both polarities, and correct the scheme count in AGENTS.md ([5d87788](https://github.com/joshxfi/noteside/commit/5d87788f14e05419d9026b30a0d6ec045800f671))

## [1.7.1](https://github.com/joshxfi/noteside/compare/v1.7.0...v1.7.1) (2026-08-12)

### Bug Fixes

* app handlers — pause autosave across pin/rename rewrites, fence overlapping notebook switches, delete updates the list functionally ([3dc89ca](https://github.com/joshxfi/noteside/commit/3dc89ca832ad5542cb68ffed82144ba5fc689d91))
* arm the table-entry step flag on every key delivery path WebKitGTK uses ([b03d745](https://github.com/joshxfi/noteside/commit/b03d74563f7ac8b94f173731a7c665dd54b0c61a))
* block preview — table entry redirects only on vertical-step keys, per-line decoration specs hoisted ([dce847c](https://github.com/joshxfi/noteside/commit/dce847c25251a41c432c88de2b2e37ef6897d2ce))
* chord safety — unknown modifier tokens rejected outright, lowercase spellings normalize, cheatsheet conflicts bind the recorded row ([ef6d36d](https://github.com/joshxfi/noteside/commit/ef6d36df169d35c02388be1a32b83afa8f3f8253))
* config parser keeps and reports recognized keys whose value does not resolve ([94c12c1](https://github.com/joshxfi/noteside/commit/94c12c1be3abd8da2e6a789afacdb643f9e1f810))
* editing session — autosaves under the config overlay update the note baseline, :w captures its edit sequence at issue time ([6a6f186](https://github.com/joshxfi/noteside/commit/6a6f1867b750e002119a0d730c5c6e41033628af))
* keep disk authoritative — rewrite commands read fresh bodies, echo suppression verifies mtime, targeted updates skip symlinks, frecency saves serialize ([23170ea](https://github.com/joshxfi/noteside/commit/23170ea005a378d98ed5a8e2aa60b500a6cc6cd8))
* mock parity — frontmatter-aware setTitle, pinned duplicates stay pinned, stem title fallback, authoritative title: key ([00afb73](https://github.com/joshxfi/noteside/commit/00afb7364fd2fbaf249950f6e828951f6fc8c920))
* overlay inputs ignore IME composition keydowns ([e5aef51](https://github.com/joshxfi/noteside/commit/e5aef514a5a2d44250030e69774bbc50eb233186))
* ship search highlight offsets as UTF-16 code units, sorted and deduped ([906dd39](https://github.com/joshxfi/noteside/commit/906dd394e264fd606fa139c9d8aaf02d74255ce5))

### Documentation

* sync AGENTS.md with the stability-pass behavior changes ([eff0681](https://github.com/joshxfi/noteside/commit/eff06812ee2fcc9d09a51ad7486b97d1fe924719))

## [1.7.0](https://github.com/joshxfi/noteside/compare/v1.6.0...v1.7.0) (2026-08-02)

### Features

* in-app context menu for web, drag-resizable sidebar, double-click rename ([02302b4](https://github.com/joshxfi/noteside/commit/02302b4c72b4f018375342c1f8a0789261196959))
* pointer ergonomics — hover selection, click commits, overlay close buttons, plain-click table links, status bar actions ([39cc453](https://github.com/joshxfi/noteside/commit/39cc4532b8d6d99b9af1496ace08b5daa926ac28))
* pointer parity quick wins — titlebar commands/new-note/settings buttons, row hover actions, clickable confirms ([b746452](https://github.com/joshxfi/noteside/commit/b74645297eb09f9f89821a2ec61b4f1b30aea3e2))
* reposition for pointer parity — vim off by default, onboarding reframe ([60aee4a](https://github.com/joshxfi/noteside/commit/60aee4a712bfda6b4d1d8c567c20728064b24dd8))

### Bug Fixes

* harden the pointer layer — stale native-menu closures, row keyboard access, hover guards, drag capture ([69b67c1](https://github.com/joshxfi/noteside/commit/69b67c1941e790c897b15877481a0590bb2173af))

### Polish

* finish the copy sweep — footer tagline, demo welcome note, docs pointer paths ([79a891e](https://github.com/joshxfi/noteside/commit/79a891e5c4cb5f3e3f2cde59473f2afbdb67c2a2))
* reposition messaging — fast, minimalist notes; mouse and keyboard both first-class ([d72ea52](https://github.com/joshxfi/noteside/commit/d72ea5213f80b102a340e214856e3d7b08f4b11c))

## [1.6.0](https://github.com/joshxfi/noteside/compare/v1.5.2...v1.6.0) (2026-07-26)

### Features

* pin notes to the top of the sidebar ([796f9fa](https://github.com/joshxfi/noteside/commit/796f9fa47df3eded4e2ff4afab326c57475c9c88))

### Bug Fixes

* forward the toast kind through the session notify bridge ([aa7e7f4](https://github.com/joshxfi/noteside/commit/aa7e7f4bd57feb87c1abaeda93051b5a51f56ec1))
* hide note frontmatter in live preview instead of parsing it as markdown ([7aece5f](https://github.com/joshxfi/noteside/commit/7aece5fe69cf658435dfe86b610a833c1234b12f))
* insert Tab at the cursor and make indent width configurable ([d6d7eab](https://github.com/joshxfi/noteside/commit/d6d7eab7cdeffc252fbd94edcee51a056363ef3b))
* keep the selected row visible in keyboard-driven lists ([59b3213](https://github.com/joshxfi/noteside/commit/59b3213a78704a2822541eefaebd314f5fc24ad3))
* stop the config buffer discarding lines it does not recognize ([0a7ee40](https://github.com/joshxfi/noteside/commit/0a7ee40df108f8f997c2e9673e84f38fa6b0c8c0))

### Performance

* count words incrementally instead of rescanning the document ([b004900](https://github.com/joshxfi/noteside/commit/b004900704574e4744850290785310c638b45027))

### Polish

* distinguish error toasts from confirmations ([f29aa1c](https://github.com/joshxfi/noteside/commit/f29aa1ce559e158f27fc3f4eae54d4fee5796eb1))

### Documentation

* record pinning, the frontmatter rule, and the word-count delta ([2760e11](https://github.com/joshxfi/noteside/commit/2760e119891eb5d61ad9901019813c302db39d34))
* record the Tab indent rule and the lossless config buffer ([080e80e](https://github.com/joshxfi/noteside/commit/080e80e038fbfe83b6c6adc12bd91b70e8ba0c6a))

## [1.5.2](https://github.com/joshxfi/noteside/compare/v1.5.1...v1.5.2) (2026-07-23)

### Bug Fixes

* prevent keyboard controls from hijacking input ([2c0f3e9](https://github.com/joshxfi/noteside/commit/2c0f3e93e12281ed9ff794c0b72615ddb9d98ad2))

## [1.5.1](https://github.com/joshxfi/noteside/compare/v1.5.0...v1.5.1) (2026-07-16)

### Bug Fixes

* declare node types for workflow test ([7862bd5](https://github.com/joshxfi/noteside/commit/7862bd5658956fce14f34ac5a144321fe939ca90))
* harden persistence and release safety ([774bcdd](https://github.com/joshxfi/noteside/commit/774bcdd45d2b6d93f2505e0f2aa4e3590252920b))

## [1.5.0](https://github.com/joshxfi/noteside/compare/v1.4.0...v1.5.0) (2026-07-13)

### Features

* add Geist Sans for note titles and Geist Mono to the font catalog ([03f1f16](https://github.com/joshxfi/noteside/commit/03f1f166aaf3e62794f552c54b244b520755e837))
* add Reveal, Duplicate, and Rename to the note context menu ([94ec97a](https://github.com/joshxfi/noteside/commit/94ec97abaa379f2e0149e19f843fa412fe2e566d))
* add search to the keyboard-shortcuts cheatsheet ([43586ba](https://github.com/joshxfi/noteside/commit/43586bae3848a21c5aa6df4907d4316a9e2402ab))
* check for updates automatically on launch (default on, throttled) ([7272d7c](https://github.com/joshxfi/noteside/commit/7272d7ccf3b9ee791b027bb21b0672f04c5f1e83))
* native right-click note menu with a delete confirmation modal ([71695cd](https://github.com/joshxfi/noteside/commit/71695cd240f2167734eb4a0d49df26ee96ee46bd))
* render tables, code blocks, tasks, and lists in live preview ([0a898d9](https://github.com/joshxfi/noteside/commit/0a898d915c439cdd835bef118e2d303f251c7b92))

### Bug Fixes

* don't arm the update-check throttle after a failed probe ([787932a](https://github.com/joshxfi/noteside/commit/787932a885d2d93ec151cfa7252001a6959ea11b))
* retitle notes without leaving a stale heading or rewriting CRLF ([845dc35](https://github.com/joshxfi/noteside/commit/845dc3518d9c09863e168e586e3e08ee7b0bc2fd))

### Polish

* lighten note-title weight to 400 and tighten its tracking ([bc220b6](https://github.com/joshxfi/noteside/commit/bc220b6cdb96401df418288ede2028d342abab96))
* reflect a boot update check in the open Settings panel ([2b25b66](https://github.com/joshxfi/noteside/commit/2b25b66ae3b5318e246e6753a61c00ef2c9903d6))
* show the Noteside logo mark on the empty states, matching onboarding ([fcb0a37](https://github.com/joshxfi/noteside/commit/fcb0a37b30501a1a77554a1e94f3c14a4b02f0b3))

### Refactors

* bump updated on a same-slug mock retitle to match the backend ([2deac54](https://github.com/joshxfi/noteside/commit/2deac54816150b4a2ee41e67d6c9c5245aa956ae))
* make Geist Mono the fixed interface font, drop the interface-font setting ([e486475](https://github.com/joshxfi/noteside/commit/e486475bfa6b1ad8ecd51ce7b5a8062640acdd50))
* remove wikilinks and backlinks ([99e1f74](https://github.com/joshxfi/noteside/commit/99e1f74faa9be38d9c56ec9dcf79fd916a9bdd05))

### Documentation

* cover markdown rendering, Geist Mono, auto-update, note menu, and cheatsheet search ([ecd8d09](https://github.com/joshxfi/noteside/commit/ecd8d09001ddc42ebeed095ad59d915745fd5fe6))
* refresh the README app screenshots for the Geist Mono UI ([35252dd](https://github.com/joshxfi/noteside/commit/35252dd438bbbb0c692e565d3db1b516a4066dc3))

## [1.4.0](https://github.com/joshxfi/noteside/compare/v1.3.1...v1.4.0) (2026-07-09)

### Features

* **desktop:** create new notebooks from the switcher ([f9d5b11](https://github.com/joshxfi/noteside/commit/f9d5b1168be25e134bd9a4a4d5778e90ce86dda8))
* **desktop:** right-click note context menu, with lucide-react icons ([7e18ea0](https://github.com/joshxfi/noteside/commit/7e18ea0a96c6d6dcb4df7125cb92f7d05b88cccf))
* **desktop:** switch between notebooks ([96c3d33](https://github.com/joshxfi/noteside/commit/96c3d334c1858f784305ea66bff787a600981e41))

### Bug Fixes

* **desktop:** clear the previous flash-toast timer instead of dismissing on identity ([2ebf73e](https://github.com/joshxfi/noteside/commit/2ebf73ec21342a934c304a73ea764f14e49bb31a))
* **desktop:** full-rescan the notebook when the watcher reports an error ([aa922c5](https://github.com/joshxfi/noteside/commit/aa922c55048975ed923336478eb0f82d78b2b342))
* **desktop:** highlight whole source char for multi-codepoint folds in content search ([d4b2aa1](https://github.com/joshxfi/noteside/commit/d4b2aa1b0b88c80dd863dd52c81f4be7821ac886))
* **desktop:** ignore a stale reconcile read superseded by a newer one ([1a1ad5a](https://github.com/joshxfi/noteside/commit/1a1ad5a5df474a58ff3978a66b3694000a8ee47c))
* **desktop:** index content-search highlight ranges into the original line ([08bdcde](https://github.com/joshxfi/noteside/commit/08bdcde44e19caeaa616565278efc9e1806366e1))
* **desktop:** notebook-switch race could write an edit into the wrong notebook ([0baeb1b](https://github.com/joshxfi/noteside/commit/0baeb1b01fbcd7ce46acf15cc419a3329421b024))
* **desktop:** re-check noteDirty after reconcile's readNote resolves ([1d5e414](https://github.com/joshxfi/noteside/commit/1d5e4142471cfc52def2125c4ebb74a08fadb454))
* **desktop:** write frecency.json atomically and clamp negative scores ([6529a17](https://github.com/joshxfi/noteside/commit/6529a176299095aa8d726322f58e43fc3985fd6d))

### Performance

* **desktop:** only recompute theme vars when the theme changes ([aee18f2](https://github.com/joshxfi/noteside/commit/aee18f215ab2e64d22cba71690e167fc768fdb98))

### Documentation

* add a GitHub downloads badge to the README ([3b435d3](https://github.com/joshxfi/noteside/commit/3b435d32dcb11cbf3a749d0208c32b8c8f251181))
* cleanup and update content ([729a51b](https://github.com/joshxfi/noteside/commit/729a51bff75e8a1d083ed37eb2b75f1d827b96d2))
* cover notebook switching and right-click note deletion ([3240867](https://github.com/joshxfi/noteside/commit/32408670fa6483c6b55a8a2b1f72bb8b1ba29a2a))
* declutter the README and consolidate dev setup into CONTRIBUTING ([d715f86](https://github.com/joshxfi/noteside/commit/d715f8664a0282fd7366d29c069cd2f1d5249b5d))
* refresh the app screenshots for the updated toolbar ([7739431](https://github.com/joshxfi/noteside/commit/7739431cf995a2e5842be763fe32a2f9c7ff1449))

## [1.3.1](https://github.com/joshxfi/noteside/compare/v1.3.0...v1.3.1) (2026-07-05)

### Bug Fixes

* **desktop:** grant window destroy so the native close button works with the close-requested hook ([e0eaa67](https://github.com/joshxfi/noteside/commit/e0eaa672df130e444713ee9d5dc44a22cead5a99))
* **desktop:** make the capability regression test a pure JSON import (CI has no node types) ([97a5d58](https://github.com/joshxfi/noteside/commit/97a5d5804f228292d3e6f2b4175c831e13e513cb))

### Polish

* **desktop:** send update downloads to the OS-aware landing page instead of GitHub releases ([2c86a17](https://github.com/joshxfi/noteside/commit/2c86a179055b19ed15139af7031c0d3ca9ef2ba1))

## [1.3.0](https://github.com/joshxfi/noteside/compare/v1.2.0...v1.3.0) (2026-07-05)

### Features

* **desktop:** add theme selection with curated base16 palettes ([d23dbdf](https://github.com/joshxfi/noteside/commit/d23dbdf51ff69dccd52dffe7ca9378088bdb4739))
* **desktop:** frecency-ranked finder recents and fuzzy results ([47c5e71](https://github.com/joshxfi/noteside/commit/47c5e7146f4b77efda3cbc39b331ffd32dc6d3f5))
* **desktop:** Mod± editor font zoom and Mod-Shift± interface zoom ([f6f2dae](https://github.com/joshxfi/noteside/commit/f6f2dae983ed8bdc815e609ed00eb297938105a9))
* **desktop:** rename note files to match their title on save ([754fe0f](https://github.com/joshxfi/noteside/commit/754fe0fe109ee05fc02cac87aed779c8a6d73ff7))
* **desktop:** two-column theme picker opening on the current theme, plus more curated themes ([b3ea1fc](https://github.com/joshxfi/noteside/commit/b3ea1fce85433e74a0b959aa630b7a68bfdfa408))
* **desktop:** use native window chrome (macOS overlay titlebar) ([5471c40](https://github.com/joshxfi/noteside/commit/5471c402d0f274241cb8d94cc27f4c2f5400b349))
* **landing:** add changelog page ([1d74512](https://github.com/joshxfi/noteside/commit/1d74512f6ac69965fc73288bd50109d9b539e065))

### Bug Fixes

* **desktop:** keep window corners rounded when an overlay is open ([576915f](https://github.com/joshxfi/noteside/commit/576915fc5684cb135a118f00a6a6ce16ec2b0824))
* **desktop:** match shifted zoom chords by glyph so Linux/WebKitGTK keyCodes can't defeat them ([438a883](https://github.com/joshxfi/noteside/commit/438a8838481714662a6f1fec7e13a23726f810cd))
* **desktop:** resolve review findings in rename-on-save and themes ([1a79f2f](https://github.com/joshxfi/noteside/commit/1a79f2f46069bbd4ea28804caf6472aa7986fc7e))
* **desktop:** tolerate a missing __APP_VERSION__ define outside Vite ([921bd2e](https://github.com/joshxfi/noteside/commit/921bd2e75056b77e17ec339c77691de07907ae2c))

### Performance

* **desktop:** copy-on-write per-record notebook index with binary-search lookups ([e2e9ab6](https://github.com/joshxfi/noteside/commit/e2e9ab6e98b846f38c45572019db5eae44b74db6))
* **desktop:** faster search/scan/render hot paths, lazy editor chunk, woff2-only fonts ([da6e927](https://github.com/joshxfi/noteside/commit/da6e927802fa37405e5ec0b81a57bb161f7eec6f))

### Polish

* **desktop:** align, unify color, and tighten the titlebar toolbar buttons ([3dad21b](https://github.com/joshxfi/noteside/commit/3dad21bc6cb64f6da0d811e1ce4d0cf03d838514))
* **desktop:** center native traffic lights and remove the unsaved-note dot ([ed791db](https://github.com/joshxfi/noteside/commit/ed791dba28a86001def6201906acf51a96254bca))

### Documentation

* catch the site and README up to themes, rename-on-save, frecency, zoom, and the new perf numbers ([475041a](https://github.com/joshxfi/noteside/commit/475041aa869ab815701eed3b88c39ec93de04df0))
* spell out that :colo is vim's :colorscheme abbreviation ([6714001](https://github.com/joshxfi/noteside/commit/6714001630e433930f64d13041347bb9fadcacab))

## [1.2.0](https://github.com/joshxfi/noteside/compare/v1.1.0...v1.2.0) (2026-06-30)

### Features

* **desktop:** open external URLs under the cursor ([b27eee0](https://github.com/joshxfi/noteside/commit/b27eee09fd65b2b6904259806ac3f82668e606f4))
* **desktop:** show app version + check for updates in Settings ([df03f39](https://github.com/joshxfi/noteside/commit/df03f395dd6f6f7326272aa9efef4ac21dabb59d))

### Bug Fixes

* **desktop:** apply cursor style and blink settings live ([c753b9a](https://github.com/joshxfi/noteside/commit/c753b9ac0779514c43f30119063740acda69accd))

## [1.1.0](https://github.com/joshxfi/noteside/compare/v1.0.0...v1.1.0) (2026-06-23)

### Features

* **desktop:** detect a genuine first launch (isFirstLaunch helper) ([382c67e](https://github.com/joshxfi/noteside/commit/382c67e506ece9e42cd9fa61b23e60cfcb65ede8))
* **desktop:** first-launch vim vs. plain-keyboard onboarding choice ([4884aae](https://github.com/joshxfi/noteside/commit/4884aae4c3254aec2ace3811365e74ba7652ba31))
* **landing:** one-click downloads for the visitor's OS ([3876bf0](https://github.com/joshxfi/noteside/commit/3876bf09a8cebf640a39b226ee4e826754ab009e))

### Polish

* **desktop:** tighten onboarding focus, copy, and CSS ([6b61006](https://github.com/joshxfi/noteside/commit/6b610061c9364832bfb3ea5e666942006d5fdb1c))
* **desktop:** trim onboarding hint to arrows + confirm ([e734436](https://github.com/joshxfi/noteside/commit/e734436e4dec2af99535d11ce94f87ed6c1a5090))
* **landing:** tidy the hero download CTA, hide demo on mobile ([12183ae](https://github.com/joshxfi/noteside/commit/12183ae36412eb7e198293c85db6aaeb6b118cb1))

### Documentation

* explain the macOS "damaged" Gatekeeper warning on first launch ([39dea52](https://github.com/joshxfi/noteside/commit/39dea521ef1e4eef8d5fabbbaae7da67629ec1b6))

## 1.0.0 (2026-06-18)

### Features

* **a11y:** visible keyboard focus ring + reduced-motion support ([6ce8a90](https://github.com/joshxfi/noteside/commit/6ce8a90b16e0e28662e840b98510de8aa895daeb))
* **desktop:** add a monochrome accent option ([dd605f1](https://github.com/joshxfi/noteside/commit/dd605f181776f1a1cec9872e93c9b19e0244ede5))
* **desktop:** add Liquid Glass icon bundle for macOS 26 (Icon Composer) ([3240ded](https://github.com/joshxfi/noteside/commit/3240dedac18ad19e5ea44f3a69b3cbb55d3ef352))
* **desktop:** app icon uses the canonical mark on the macOS icon grid ([e589627](https://github.com/joshxfi/noteside/commit/e5896279850819b8ab8fbb49f4e9dcfd7d34127b))
* **desktop:** brand app icon + sidebar wordmark cursor ([f302666](https://github.com/joshxfi/noteside/commit/f302666f7d3d64ce996d516e93c75023cb23c33c))
* **desktop:** brand the vault picker with the Noteside wordmark ([4989e3c](https://github.com/joshxfi/noteside/commit/4989e3c4160e3ab4ffad6be0d26250ac38b31dd2))
* **desktop:** bundle fonts locally for offline use ([5ff1c47](https://github.com/joshxfi/noteside/commit/5ff1c473c6cb1868e96cfc56715c3110eb9a1900))
* **desktop:** CodeMirror 6 vim editor + backend-wired UI ([9e11efb](https://github.com/joshxfi/noteside/commit/9e11efbfc238737de53aa4c8c6cb4a6705ca8ef6))
* **desktop:** enforce single instance ([a8a0dc6](https://github.com/joshxfi/noteside/commit/a8a0dc6e8cfb52b051c60a28ef1efcd0121eff27))
* **desktop:** files-as-truth Rust vault backend ([ef3737b](https://github.com/joshxfi/noteside/commit/ef3737bb6fdb801a8bbe44f238952c5e4f48dbfc))
* **desktop:** first-class keyboard shortcuts for non-vim users ([4184009](https://github.com/joshxfi/noteside/commit/4184009938a9cfddbd31cb3eaa4966a68decf8d7))
* **desktop:** in-note find (Mod-f) for non-vim users ([cec27e4](https://github.com/joshxfi/noteside/commit/cec27e439301c46b941dd957b14cce2f21650f5f))
* **desktop:** inline live-preview (Obsidian-style markdown rendering) ([70d6f56](https://github.com/joshxfi/noteside/commit/70d6f566ab1759bd6601f7d0446c98dbedccfe70))
* **desktop:** leader command palette + ex-commands + hlsearch ([539f839](https://github.com/joshxfi/noteside/commit/539f839f082eeb5ca1a67952d522f3e4505d7ba0))
* **desktop:** logo-tile picker + rename vault->notebook in UI ([1b25841](https://github.com/joshxfi/noteside/commit/1b25841e9ad64fbd789474a850b65533253d2aae))
* **desktop:** persist user keymaps in ~/.notesiderc ([403e4c2](https://github.com/joshxfi/noteside/commit/403e4c2681e3d8666fda2adc71ec1ed46d0c3dc9))
* **desktop:** round the native window corners ([16a6c73](https://github.com/joshxfi/noteside/commit/16a6c7346f9e17b9be8552ee650e4b1de4b0c3e9))
* **desktop:** unified finder — search files + content by default ([60b20d7](https://github.com/joshxfi/noteside/commit/60b20d7839be3d6eb3412446f8b7ec740157735f))
* **desktop:** vim-first notes app on Tauri 2 + React 19 ([24df29e](https://github.com/joshxfi/noteside/commit/24df29ee13a40e2b22ced62ffa60a892ac8f7a0f))
* **desktop:** watch vault for external changes ([d226392](https://github.com/joshxfi/noteside/commit/d2263922ff2c41711e5f42b98e8aba47b27f955c))
* **desktop:** wikilinks + backlinks ([[links]], autocomplete, gf, panel) ([d369647](https://github.com/joshxfi/noteside/commit/d36964701f3f552f5a086f66a4faf02d762f8c41))
* **docs:** add Fumadocs documentation site ([ea36969](https://github.com/joshxfi/noteside/commit/ea36969e84e999105009e597a5db9c8fd7f9df93))
* **finder:** Home/End/PageUp/PageDown navigation + listbox ARIA ([ba47cda](https://github.com/joshxfi/noteside/commit/ba47cdac226df821360ae23d8d8f2138f64e6a0d))
* **help:** discoverable shortcuts link in Settings; clickable cheatsheet close; legible "Esc" hints ([9b9e54f](https://github.com/joshxfi/noteside/commit/9b9e54f6dd3267daf2e93f8fbf019219e541af7a))
* **keys:** close, reopen, follow, search-nav & note-stepping chords + sidebar ARIA ([5603935](https://github.com/joshxfi/noteside/commit/5603935e2fa7fb3dda1f6d5a8eceaaf25a72b051))
* **keys:** in-app shortcut editor (editable cheatsheet) + declutter Settings footer ([e0c7995](https://github.com/joshxfi/noteside/commit/e0c79959c274d870e7bee19fae6767bebc0ca7a6))
* **landing,docs:** surface the performance story — native, in-memory, the numbers ([424e15f](https://github.com/joshxfi/noteside/commit/424e15f404b7bd6628205290c0d7f24ba16668a2))
* **landing:** brand logo + brand guide page ([c9e4889](https://github.com/joshxfi/noteside/commit/c9e48892c2d65eb2026d71f3c3d123ff566408b3))
* **landing:** marketing site with embedded live demo ([640ef6c](https://github.com/joshxfi/noteside/commit/640ef6c7e4ecb2610d6037ad72d8a3d82240e2f4))
* **landing:** remove theme toggle (light-only, matches the design) ([d3ef656](https://github.com/joshxfi/noteside/commit/d3ef656b66336e8e47638cc9015b94250657270a))
* **search:** finder matches note titles + previews from the in-memory cache ([0b4947e](https://github.com/joshxfi/noteside/commit/0b4947ec8decfe8820558800d11a0fe4df298926))
* **seo:** landing + docs SEO, OG cards, cross-links, and attribution ([f2d62e2](https://github.com/joshxfi/noteside/commit/f2d62e26070fc0a93720f2bd47880c13c3fdf4ef))
* **settings:** interface-size scale for the UI chrome (editor stays immune) ([2f9aa01](https://github.com/joshxfi/noteside/commit/2f9aa017b6567160a097a12cba7840e7822abcb9))
* **settings:** relative line numbers toggle, defaulting to absolute ([41d5323](https://github.com/joshxfi/noteside/commit/41d53234385b3a7419e772ab4bb1f8f00fc83f07))

### Bug Fixes

* **a11y:** finder combobox aria-activedescendant; aria-current=page; tidy ([00e8c51](https://github.com/joshxfi/noteside/commit/00e8c51c38dcb9b351baa43a8065e7bd42dfc811))
* address final-audit findings across docs, landing, and repo ([3feb18a](https://github.com/joshxfi/noteside/commit/3feb18a8be2d04b87355ee061eecc4b28437b47f))
* **brand:** match the app icon + logo to the brand guide (Newsreader mark) ([4ce4fa7](https://github.com/joshxfi/noteside/commit/4ce4fa72a93ebfd0059f77cf88054d776b5a6505))
* **deps:** bump esbuild under Vite 7 to clear the npm audit ([cbf79df](https://github.com/joshxfi/noteside/commit/cbf79df58f85b58c7c1b0a97f5eb8dc5ea2c6fcd))
* **desktop:** bind autosave to its note; harden watcher + grep ([fb2d123](https://github.com/joshxfi/noteside/commit/fb2d12331ec809d9ddbdeb2e288803eac9a790d5))
* **desktop:** guard EditingSession against out-of-order open()/reconcile races ([3cb4026](https://github.com/joshxfi/noteside/commit/3cb4026c3e78440510fa7266074fe997daa836b1))
* **desktop:** hide the vim block cursor while a command or overlay is focused ([ea76ce3](https://github.com/joshxfi/noteside/commit/ea76ce35dc5423cf39035641331799b76f822a7e))
* **desktop:** Mod-f toggles the find panel (closes it if open) ([c953623](https://github.com/joshxfi/noteside/commit/c9536238681687ffdf5b8f2e1c30c85e8a4d02be))
* **desktop:** no active-line band over a visual-mode selection ([7ae1a49](https://github.com/joshxfi/noteside/commit/7ae1a49a0d4403888ee84260f51bd919756c6d0a))
* **desktop:** replace sidebar Unicode glyphs with crisp inline SVG icons ([3415e33](https://github.com/joshxfi/noteside/commit/3415e33f98b2315b8b97c206997744e2650e6a6c))
* **desktop:** selection showed CodeMirror's default lavender, not the theme color ([94437c3](https://github.com/joshxfi/noteside/commit/94437c316bafb73ffc121d3c47caa7dfd5dc4105)), closes [#d7d4f0](https://github.com/joshxfi/noteside/issues/d7d4f0)
* **desktop:** stop the native selection bleeding across the editor ([8685b27](https://github.com/joshxfi/noteside/commit/8685b27123afcfc61b912905a3186cc7840b07c0))
* **desktop:** vim cursor accent, single status bar, larger fonts ([ecabd9f](https://github.com/joshxfi/noteside/commit/ecabd9ff561992914f9ee1bb0d1004496218f2ca)), closes [#ff9696](https://github.com/joshxfi/noteside/issues/ff9696)
* **desktop:** wire insert-escape mapping (e.g. jj) to the editor ([a7045cb](https://github.com/joshxfi/noteside/commit/a7045cbb76e1c25a4fd352649d0f7c69b9364c08))
* **keys:** apply chord rebinds to the open editor live (CM compartment) ([b255b26](https://github.com/joshxfi/noteside/commit/b255b26b8bc66d93022ccd2c213ef7ae3931eb87))
* **keys:** review fixes — live aria-labels, no redundant overrides, single tab-stop ([8ad3c05](https://github.com/joshxfi/noteside/commit/8ad3c05acf921757235bfa38a74c24dafe2009a8))
* **keys:** wire F3/Shift-F3 into the command table (search-nav was orphaned) ([3b98b9c](https://github.com/joshxfi/noteside/commit/3b98b9c9adf776fd4ae3be131fc1ded4670e92d7))
* **security:** restrict note IPC to .md paths inside the notebook ([c3922a2](https://github.com/joshxfi/noteside/commit/c3922a25da4767a09d68dcae3a1e0be01adedd6d))
* **settings:** config is persisted — correct the panel copy ([e48cbc6](https://github.com/joshxfi/noteside/commit/e48cbc6fd740684d6f471b194cdc4d34f4e377a7))
* **tauri:** bundle identifier no longer ends in .app ([cbf9f5c](https://github.com/joshxfi/noteside/commit/cbf9f5cfffa07135a6ba5f91ae3cbb9d728de1ac))
* **ui-scale:** ellipsis sidebar titles at scale; symmetric stepper clamp ([effac46](https://github.com/joshxfi/noteside/commit/effac46c5933d9c76025d8405bf2f7c67a7cbb1a))

### Performance

* **desktop:** benchmark harness + baseline numbers ([e6e59db](https://github.com/joshxfi/noteside/commit/e6e59db59b6c2c73e673d534edcc9a098172fe32))
* **desktop:** first performance pass — lazy autosave, off-mutex search, blocking workers ([4f60afa](https://github.com/joshxfi/noteside/commit/4f60afa25e37d0ec1fa33f61769f4a05581a0015))
* **desktop:** move the backlinks scan into Rust (indexed, off the JS thread) ([b985dbe](https://github.com/joshxfi/noteside/commit/b985dbe5cdc9c514538914fbb70beb9c622c1cec))
* **desktop:** split editor/react vendor chunks ([aca96ae](https://github.com/joshxfi/noteside/commit/aca96ae857fd8edad5b09c07ca9a8b80452fccf2))
* **desktop:** virtualize the sidebar list for large notebooks ([a0441fa](https://github.com/joshxfi/noteside/commit/a0441fae638b4bd999bd9489a944294945e1e483))
* **editor:** debounced exact dirty check; cancel autosave on revert-to-saved ([428b189](https://github.com/joshxfi/noteside/commit/428b1896443242769c17949b33b89f5b57ade36f))

### Polish

* **copy:** drop the 'local-first, keyboard-first' stutter — use 'offline & keyboard-first' ([9fe9068](https://github.com/joshxfi/noteside/commit/9fe90681b161f614eaf4a8135ebe50dbcdd6dfde))
* **demo:** drop 'chrome' wording from the seed notes ([382ad5b](https://github.com/joshxfi/noteside/commit/382ad5b7b4baccf64ece629bd3fc862ec991232c))
* **landing,docs:** widen keycast caption, drop 'Tauri' from the pitch, replace 'chrome' wording ([6632a8b](https://github.com/joshxfi/noteside/commit/6632a8bbbf128650da7c48196af30fc904e16580))
* **settings:** match row focus to the finder/cheatsheet outline; drop redundant hint ([5b63b67](https://github.com/joshxfi/noteside/commit/5b63b674ca76cf092d646081a09bc05c7f6eac8b))
* **ui:** bump finder/palette/backlinks chrome to the readable floor ([30705c1](https://github.com/joshxfi/noteside/commit/30705c178edbec35f6e700296f20d08a585494c7))
* **ui:** cheatsheet focus matches the finder selection; space the subhead ([ed46c75](https://github.com/joshxfi/noteside/commit/ed46c758cd9b0e0c8fc12372694aa4639e6793de))
* **ui:** raise min editor font size 14→16; bump undersized chrome text ([0b0483b](https://github.com/joshxfi/noteside/commit/0b0483ba339c8b9fa0f543a74c17493a080319ba))

### Refactors

* **brand:** extract brand guide into a standalone reference app ([97a2b8b](https://github.com/joshxfi/noteside/commit/97a2b8b7f493a6094264446416790e90e030ae77))
* **desktop:** extract EditingSession store from App.tsx ([0a5614e](https://github.com/joshxfi/noteside/commit/0a5614e6a6ff608ac8cce558c4ea1585d50828ab))
* **desktop:** give NotebookState a method interface for watcher-echo suppression ([9d74144](https://github.com/joshxfi/noteside/commit/9d74144ce61c5f2e19778d1023b060440876ee57))
* **landing:** migrate styling to Tailwind v4 utilities ([4b2a67f](https://github.com/joshxfi/noteside/commit/4b2a67f4e243370cad46c1a801104e11662f2d90))
* rename "vault" → "notebook" across the codebase ([09a0bbd](https://github.com/joshxfi/noteside/commit/09a0bbdbffb1d60e75431f724702be3a0351341c))
* rename CamelCase source files to kebab-case ([da889d3](https://github.com/joshxfi/noteside/commit/da889d30aef1f47312787d29950a24729cf1fa77))

### Documentation

* add AGENTS.md as the canonical agent guide; CLAUDE.md points to it ([4b8394f](https://github.com/joshxfi/noteside/commit/4b8394f979c5065306655699c9bf921cdd58bafc))
* add app screenshot to the README ([8fd8ca9](https://github.com/joshxfi/noteside/commit/8fd8ca9b56069ef17ae791dafc27900230026223))
* add format:check to the gates; align release rules with config ([ccfbce5](https://github.com/joshxfi/noteside/commit/ccfbce50bb93bf90667da89f455c81694b8dba05))
* add repository README ([7ec391d](https://github.com/joshxfi/noteside/commit/7ec391d3b0092ad211cd0fbd9f75a5f235b1bec1))
* add test commands to README ([126659a](https://github.com/joshxfi/noteside/commit/126659a242f86884648fd0b79a3c7373a730968f))
* **agents:** document the release pipeline (semantic-release + CI) ([c1a42c7](https://github.com/joshxfi/noteside/commit/c1a42c7aa0103ec517e262c1309e89c45d4e757f))
* **agents:** drop the CLAUDE.md import note — keep AGENTS.md tool-agnostic ([8e3d1b6](https://github.com/joshxfi/noteside/commit/8e3d1b6f0bdca6cd00f1a9f1bd8c7ddf1e74fe98))
* **agents:** drop the design-handoff note, keep only what helps agents work ([fd99523](https://github.com/joshxfi/noteside/commit/fd9952349b2a2fa4aa341d7eab3b8d29feb26106))
* **agents:** fix three stale claims (apps/docs, build scope, fuzzy = path-only) ([c2d2cb0](https://github.com/joshxfi/noteside/commit/c2d2cb0887791c5417ebb4abe94fcafbeb2d7df3))
* desktop fonts are vendored ([@fontsource](https://github.com/fontsource)), genuinely offline ([6d54f9a](https://github.com/joshxfi/noteside/commit/6d54f9a08ca1ca7d266fba226be643a6d5435c37))
* download & install content for the release ([66e309d](https://github.com/joshxfi/noteside/commit/66e309de7b712f5164fb0f81636bb99a5b9af1d7))
* drop the README roadmap; make contributing actually useful ([56f3c62](https://github.com/joshxfi/noteside/commit/56f3c629621c4446ac69690303985c0840927052))
* **landing:** position as keyboard-first (vim AND shortcuts), not vim-only ([2e1359b](https://github.com/joshxfi/noteside/commit/2e1359b61a4a516b40a62c2ea3b6ca5d5e9c3870))
* **perf:** drop the 'not Electron' comparison — keep the positive native framing ([17e1a7c](https://github.com/joshxfi/noteside/commit/17e1a7c9db6d827c239d252a1cd3e5e33866cb4e))
* **perf:** refresh content-search numbers after the perf pass (~2ms/1k, ~20ms/10k, ~100ms/50k) ([8832c19](https://github.com/joshxfi/noteside/commit/8832c195cb4e713c512397b585e929beee3606e8))
* position as keyboard-first (vim and shortcuts), not vim-only ([2f1affd](https://github.com/joshxfi/noteside/commit/2f1affd54ed54fb39fb158dc14ee73a08fe54c57))
* **readme:** refresh hero screenshots from the demo build ([8d34340](https://github.com/joshxfi/noteside/commit/8d34340d4aed13ef466be9815b37ea2cb6bca22e))
* refresh for v1 — new chords, in-app keymap editor, interface-size + relative-numbers ([319818e](https://github.com/joshxfi/noteside/commit/319818eeb00ff670b28d3e0ae98e14528db9ef3e))
* rewrite README + add logo & MIT license for open-source release ([2f54472](https://github.com/joshxfi/noteside/commit/2f5447276834535f945f2be08b9859722c13623d))
* theme-adaptive README screenshot (dark variant for GitHub dark mode) ([583d4a0](https://github.com/joshxfi/noteside/commit/583d4a04101e293d12c96745e3be877aae5d5b62))
* update README for the v1 app (vault, CM6 vim, search, releasing) ([1b99d39](https://github.com/joshxfi/noteside/commit/1b99d39f6cd175196a86af58171436165e7796a5))

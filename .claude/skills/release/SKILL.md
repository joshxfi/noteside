---
name: release
description: Ship a Noteside desktop release through the Release GitHub Action with the gh CLI. Use when asked to cut, publish or preview a release, rerun a failed release build, or rewrite a release's notes.
---

# Release

The whole release runs through `gh`. No browser is needed. AGENTS.md §Releases describes the pipeline. This skill is the procedure.

## 1. Check that main is ready

```bash
git fetch -q origin
gh pr list --state open --base main          # anything meant for this release still open?
gh run list --branch main --workflow ci.yml --limit 1 \
  --json conclusion,headSha --jq '.[0]'      # CI on the tip of main must be "success"
git describe --tags --abbrev=0 origin/main   # the last release
git log --oneline "$(git describe --tags --abbrev=0 origin/main)"..origin/main
```

Don't release while CI on main is red or still running. The version comes from the commits since the last tag. `feat` makes a minor release, and `fix`, `perf`, `refactor` or `polish` a patch. Only `docs`, `chore`, `test` or `ci` commits mean semantic-release publishes nothing.

## 2. Dry run

```bash
gh workflow run release.yml --ref main -f dry_run=true
gh run list --workflow release.yml --limit 1 --json databaseId --jq '.[0].databaseId'
gh run watch <id> --exit-status
gh run view <id> --log | grep -E "next release version|release type"
gh run view <id> --log | grep -A30 "Release note for version" | sed 's/^.*Z //'
```

Tell the user the version and the notes, then go on only if they asked for the release itself.

## 3. Release

```bash
gh workflow run release.yml --ref main -f dry_run=false
gh run watch <id> --exit-status --interval 30
gh run view <id> --json jobs --jq '.jobs[] | "\(.name): \(.conclusion)"'
```

The run takes 15 to 25 minutes, so run the watch in the background. It tags the release, writes CHANGELOG.md and creates a draft GitHub Release. Four builds then attach their files: macOS Apple Silicon, macOS Intel, Linux and Windows. The publish job makes the release public only after all four succeed.

**A macOS build shows `cancelled` with no steps run.** No Mac runner picked it up within the job's 15 minutes. Rerun only the failed jobs, and publishing then happens on its own:

```bash
gh run view <id> --json jobs --jq '.jobs[] | select(.conclusion=="cancelled") | {name, steps: (.steps|length)}'
gh run rerun <id> --failed
```

A build that failed with steps run is a real failure. Read `gh run view <id> --log-failed` before rerunning anything. Signing failures are covered in AGENTS.md §Releases.

## 4. Release notes

A squash-merged PR becomes one commit, so the generated notes give the whole PR one line. When the user wants fuller notes, rewrite the GitHub release text. Leave CHANGELOG.md as the workflow wrote it.

The landing changelog page (`apps/landing/src/changelog.ts`) parses the release text. Keep this shape:

```markdown
## [1.9.0](https://github.com/joshxfi/noteside/compare/v1.8.3...v1.9.0) (2026-12-10)

### Features

- **scope:** One line per change, written for users.

### Bug Fixes

- **scope:** One line per fix.
```

- Each entry fits on one line that starts with `* `. The parser ignores continuation lines.
- The `**scope:**` prefix and a trailing `([hash](url))` commit link are optional.
- List what a user notices. Leave out tests, refactors and anything that changes behaviour only inside this same release.
- Write plain sentences. If `~/.claude/skills/unslop/SKILL.md` exists, apply its rules before publishing.

Check that every entry parses, then publish the text:

```bash
python3 - notes.md <<'EOF'
import re, sys
B = re.compile(r'^\*\s+(?:\*\*(.+?):\*\*\s+)?(.+?)(?:\s+\(\[([0-9a-f]+)\]\((.+?)\)\))?$')
cur, out = None, {}
for raw in open(sys.argv[1]):
    l = raw.strip()
    if l.startswith("### "): cur = l[4:]; out[cur] = [0, 0]
    elif cur and l.startswith("* "): out[cur][0] += 1; out[cur][1] += bool(B.match(l))
print(out)  # each section: [entries, entries that parse]; the two must match
EOF
gh release edit v<version> --notes-file notes.md
```

The text can be edited while the release is still a draft, because the publish job changes only the draft flag.

## 5. Report

Check the updater feed first. The four legs merge their entries into one `latest.json`, so a leg that lost the race leaves installed apps of that platform without the update:

```bash
curl -sL https://github.com/joshxfi/noteside/releases/latest/download/latest.json \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['version']); [print(k, bool(v.get('signature'))) for k,v in sorted(d['platforms'].items())]"
```

It should name the new version and list `darwin-aarch64`, `darwin-x86_64`, `linux-x86_64` and `windows-x86_64` (plus their `-app`, `-appimage`, `-nsis` and `-msi` variants), each with a signature. A missing platform means rerunning that leg.

Report the release URL (`gh release view v<version> --json url,assets`), the builds and their results, and any rerun. The landing caches release data per browser session. Users on the previous version see the update badge at their next launch.

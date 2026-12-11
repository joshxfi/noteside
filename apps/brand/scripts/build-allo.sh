#!/usr/bin/env bash
# Rebuild the Allo font files every app ships, from the allo-font npm package.
# Allo (Josh Puckett, SIL OFL 1.1, no Reserved Font Name) is variable in weight,
# roundness (ROND) and optical size. The brand pins roundness at 40, so the
# instancer drops that axis and keeps wght + opsz.
#   desktop: the full glyph set (offline app, non-Latin notes)
#   landing, docs, brand: a Latin subset, about 270 KB
# Needs fonttools with brotli: pip install "fonttools[woff]"
#   Usage: bash apps/brand/scripts/build-allo.sh [version]
set -euo pipefail

VERSION="${1:-1.2.4}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

(cd "$WORK" && npm pack "allo-font@$VERSION" --silent >/dev/null && tar xzf allo-font-*.tgz)
SRC="$WORK/package/fonts/webfonts"

fonttools varLib.instancer "$SRC/AlloVariable.woff2" ROND=40 -o "$WORK/r40.ttf"
fonttools ttLib.woff2 compress -o "$WORK/Allo-R40.woff2" "$WORK/r40.ttf"

LATIN="U+0000-00FF,U+0100-024F,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,\
U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1E00-1EFF,U+2000-206F,U+20A0-20CF,\
U+2190-21FF,U+2212,U+2215,U+2303,U+2318,U+2325,U+2326,U+2387,U+238B,U+23CE,U+21E7,U+FEFF,U+FFFD"
subset() { # <in> <out>
  pyftsubset "$1" --unicodes="$LATIN" --layout-features='*' --flavor=woff2 --output-file="$2"
}
subset "$WORK/r40.ttf" "$WORK/Allo-R40-latin.woff2"
subset "$SRC/Allo-Oblique.woff2" "$WORK/Allo-Oblique-latin.woff2"

DESK="$ROOT/apps/desktop/src/assets/fonts"
cp "$WORK/Allo-R40.woff2" "$SRC/Allo-Oblique.woff2" "$DESK/"
cp "$WORK/package/OFL.txt" "$DESK/Allo-OFL.txt"
for app in landing docs brand; do
  out="$ROOT/apps/$app/public/fonts"
  mkdir -p "$out"
  cp "$WORK/Allo-R40-latin.woff2" "$WORK/Allo-Oblique-latin.woff2" "$out/"
  cp "$WORK/package/OFL.txt" "$out/Allo-OFL.txt"
done
echo "Allo $VERSION written to apps/desktop/src/assets/fonts and apps/{landing,docs,brand}/public/fonts"

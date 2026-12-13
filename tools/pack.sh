#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# tools/pack.sh: build the release zip in dist/ (for extensions.gnome.org
# or a GitHub release). Only what the extension needs at runtime goes in:
# no tests/, tools/, docs/, public/ or Markdown files (EGO review rule:
# "should not include files that are not necessary for it to function").
#
#     bash tools/pack.sh
#
# Install the result. WARNING: if the development LINK exists, run `unlink`
# on it first: `gnome-extensions install --force` over a link deletes the
# files the link points to (this project folder!). See README.
#     gnome-extensions install dist/clipboard-panel@ali-zafar-awan.github.io.shell-extension.zip
set -euo pipefail

PROJECT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT"

# Every top-level module except the two GNOME finds by itself
# (extension.js, prefs.js, also metadata.json, stylesheet.css, schemas/).
extra=(--extra-source=LICENSE --extra-source=ui --extra-source=prefs)
for f in *.js; do
    case "$f" in extension.js|prefs.js) ;; *) extra+=("--extra-source=$f") ;; esac
done

mkdir -p dist
gnome-extensions pack --force --out-dir=dist "${extra[@]}" .

zip="dist/clipboard-panel@ali-zafar-awan.github.io.shell-extension.zip"
echo "Built $zip:"
unzip -Z1 "$zip"

# Safety net: development files must never end up in the zip.
if unzip -Z1 "$zip" | grep -qE '^(tests|tools|docs|public)/|\.md$'; then
    echo "ERROR: development files in the zip" >&2
    exit 1
fi

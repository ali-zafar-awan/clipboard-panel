# Releasing

One GitHub repository, `ali-zafar-awan/clipboard-panel` (public), two
branches:

| Branch | Where | Contains |
|---|---|---|
| `dev` | this folder, pushed to GitHub | Everything: source, tests, tools, docs |
| `main` (default) | `../clipboard-panel-release` (a git worktree) | Only `README.md`, `CHANGELOG.md`, `screenshot.png`, `LICENSE`: what visitors see first |

The release zips are attached to GitHub Releases of the same repository.
The public files are written here, in `public/` on `dev`, and copied to
`main` at release time. Push `dev` whenever you like (`git push`).

## What is a git worktree?

A second folder attached to the same repository, with a different branch
checked out. `../clipboard-panel-release` always has `main`; this folder
always has `dev`. No branch switching, and the two never mix files.
`git worktree list` shows both.

## Version numbers

[Semantic Versioning](https://semver.org), `MAJOR.MINOR.PATCH`:
- PATCH (0.1.0 → 0.1.1): bug fixes only.
- MINOR (0.1.1 → 0.2.0): new features or settings.
- MAJOR: 1.0.0 once it is stable and on extensions.gnome.org; later only
  for big incompatible changes.

The version lives in `metadata.json` → `version-name` (shown to users).
Do not add a `version` field (extensions.gnome.org sets its own).

## Steps for a new release (example: 0.1.1)

In GNOME Terminal:

```bash
cd /run/media/ali-zafar-awan/Data/Clipboard

# 1. Tests
gjs -m tests/run.js
for t in 4 5 6 7; do bash tools/headless/test-phase$t.sh || break; done

# 2. Version + notes: set "version-name": "0.1.1" in metadata.json, add a
#    "## 0.1.1 (date)" section at the top of public/CHANGELOG.md, and update
#    public/README.md if features or settings changed.

# 3. Build the zip, commit and push dev
bash tools/pack.sh
git add -A && git commit -m "Release 0.1.1" && git push

# 4. Copy the public files to main and push main
cp public/README.md public/CHANGELOG.md public/screenshot.png LICENSE ../clipboard-panel-release/
cd ../clipboard-panel-release
git add -A && git commit -m "0.1.1" && git push origin main

# 5. Publish the release (the tag is created on main, which is public)
gh release create v0.1.1 \
  ../Clipboard/dist/clipboard-panel@ali-zafar-awan.github.io.shell-extension.zip \
  --target main --title "Clipboard Panel 0.1.1" --notes-file - <<'NOTES'
…paste the 0.1.1 section of CHANGELOG.md here…
NOTES
```

Release tags (`v0.1.1`) are made on `main` by `gh release create … --target main`;
don't create `v…` tags on `dev`.

Then install the zip on your own desktop (`gnome-extensions install --force
dist/…zip`, log out and back in) and check it once more.

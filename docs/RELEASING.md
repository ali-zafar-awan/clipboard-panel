# Releasing

One GitHub repository, `ali-zafar-awan/clipboard-panel` (public), and two
branches:

| Branch | Where | Contains |
|---|---|---|
| `dev` | **this folder, local only, never pushed** | Everything: source, tests, tools, docs, history |
| `main` | `../clipboard-panel-release` (a git worktree), pushed to GitHub | Only `README.md`, `CHANGELOG.md`, `screenshot.png`, `LICENSE` |

The release zips are attached to GitHub Releases of the same repository.
The public files are written here, in `public/` on `dev`, and copied to
`main` at release time.

Guards against pushing `dev` by accident (local only, not in git):
- `git config branch.dev.pushRemote no-push-dev-is-private`: a plain
  `git push` on `dev` fails.
- `.git/hooks/pre-push`: refuses any push of `dev`, even
  `git push --all` or `git push origin dev`.

**Backups:** `dev` exists only on this drive. Copy the folder (or run
`git bundle create /path/to/usb/clipboard-dev.bundle dev`) to a USB stick
or another disk now and then.

**What stays private:** tests, tools, docs, CLAUDE.md and the history.
The release zip itself contains the extension's JavaScript: GNOME
extensions are not compiled, so anyone who downloads a release can read
the code. Minifying or obfuscating is not an option: GPL needs the source
to be available, and extensions.gnome.org rejects it.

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

# 3. Build the zip, commit on dev (local), tag
bash tools/pack.sh
git add -A && git commit -m "Release 0.1.1" && git tag v0.1.1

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

Do not `git push --tags` from this folder: the `v…` tags on `dev` point at
private commits. `gh release create … --target main` makes the public tag.

Then install the zip on your own desktop (`gnome-extensions install --force
dist/…zip`, log out and back in) and check it once more.

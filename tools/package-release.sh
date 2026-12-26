#!/usr/bin/env bash
# Builds the all-in-one release zip from HEAD:
#   ElixerScripts/
#     Elixer Scripts.exe        (launcher/src-tauri/target/release/elixer-launcher.exe)
#     START HERE.txt            (docs/START-HERE.txt)
#     RuneLite bot profile.properties  (docs/runelite-bot-profile.properties)
#     runtime/                 (every tracked runtime file at HEAD + 7za.exe)
#     runtime/.elixer-manifest.json  (blob hashes the self-updater diffs against)
#
# Usage: tools/package-release.sh <output-dir> [launcher-exe]
# launcher-exe defaults to target/release/elixer-launcher.exe; while a running
# launcher locks that file, cargo still leaves the fresh build in
# target/release/deps/elixer_launcher.exe, so pass that one instead.
# HEAD must be committed and pushed: the updater compares installs against
# origin/main, so a zip from an unpushed commit would "update" backwards.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:?usage: package-release.sh <output-dir> [launcher-exe]}"
exe="${2:-$repo/launcher/src-tauri/target/release/elixer-launcher.exe}"
stage="$out/ElixerScripts"
zip="$out/elixer-osrs-bot-all-in-one.zip"

if [ -n "$(git -C "$repo" status --porcelain --untracked-files=no)" ]; then
  echo "working tree has uncommitted changes" >&2
  exit 1
fi
git -C "$repo" fetch -q origin main
commit="$(git -C "$repo" rev-parse HEAD)"
if [ "$commit" != "$(git -C "$repo" rev-parse origin/main)" ]; then
  echo "HEAD is not pushed to origin/main" >&2
  exit 1
fi

rm -rf "$stage" "$zip"
mkdir -p "$stage"
git -C "$repo" archive "$commit" runtime | tar -x -C "$stage"
cp "$repo/runtime/Includes/WaspQuests/resources/7za.exe" "$stage/runtime/Includes/WaspQuests/resources/"
cp "$exe" "$stage/Elixer Scripts.exe"
cp "$repo/docs/START-HERE.txt" "$stage/START HERE.txt"
cp "$repo/docs/runelite-bot-profile.properties" "$stage/RuneLite bot profile.properties"

git -C "$repo" ls-tree -r -z "$commit" runtime | python -I -c '
import json, sys
commit, dest = sys.argv[1:3]
files = {}
for record in sys.stdin.buffer.read().split(b"\0"):
    if not record:
        continue
    meta, path = record.split(b"\t", 1)
    _mode, kind, sha = meta.split()
    if kind == b"blob":
        files[path.decode()[len("runtime/"):]] = sha.decode()
with open(dest, "w", encoding="utf-8") as f:
    json.dump({"commit": commit, "files": files}, f, indent=1)
print(len(files), "files in manifest for", commit[:7])
' "$commit" "$stage/runtime/.elixer-manifest.json"

"$repo/runtime/Includes/WaspQuests/resources/7za.exe" a -tzip -mx=7 "$zip" "$stage" > /dev/null
ls -la "$zip"

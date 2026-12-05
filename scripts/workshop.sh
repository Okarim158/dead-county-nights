#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# Assembles the Steam Workshop upload folder for Dead County Nights from this repository:
#   <target>/workshop.txt, <target>/preview.png, <target>/Contents/mods/DeadCountyNights/...
# Only files tracked by git under Contents/ are copied; the jar is taken from the last commit (HEAD).
# Sources (java/), tools/, scripts/, workshop/screens and documentation are never copied.
#
# Usage: bash scripts/workshop.sh <target folder>
#   The target must not exist yet, or be an empty folder.
#   CHECK="<command>"  optional: run that command at the end with the target folder appended as its last argument,
#                      and fail if it fails.
# Refuses to run when the repository has uncommitted changes (a freshly built, uncommitted jar is reported and not
# used) or the jar is not in HEAD.
set -euo pipefail

TARGET=${1:?usage: bash scripts/workshop.sh <target folder>}
REPO=$(cd "$(dirname "$0")/.." && pwd)
MOD=Contents/mods/DeadCountyNights
JAR=$MOD/42/media/java/client/DeadCountyNights.jar

fail() { echo "workshop.sh: $*" >&2; exit 1; }

cd "$REPO"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "not a git repository: $REPO"

# Uncommitted changes anywhere (including untracked files), except a rebuilt jar (the committed one is used).
DIRTY=$(git status --porcelain --untracked-files=all | grep -v -F -x -e "?? $JAR" -e " M $JAR" -e "M  $JAR" -e "MM $JAR" || true)
[ -z "$DIRTY" ] || fail "repository has uncommitted changes, commit or stash them first:
$DIRTY"

git cat-file -e "HEAD:$JAR" 2>/dev/null || fail "jar not committed: $JAR (build it with java/build.sh and commit it)"
[ "$(git cat-file -s "HEAD:$JAR")" -gt 0 ] || fail "jar in HEAD is empty: $JAR"
if [ -f "$JAR" ] && ! git diff --quiet HEAD -- "$JAR"; then
    echo "workshop.sh: note: $JAR in the working tree differs from HEAD; the committed jar is used" >&2
fi
[ -f workshop/workshop.txt ] || fail "missing workshop/workshop.txt"
[ -f workshop/preview.png ] || fail "missing workshop/preview.png"
# Every line of description.bbcode, blank ones included, must be a description= line: the game uploads the description
# from workshop.txt, so a missing blank line removes the gap between paragraphs on the Workshop page.
python3 - "$REPO/workshop" <<'PY' || fail "workshop.txt description differs from description.bbcode"
import sys; w=sys.argv[1]
d=[l[12:] for l in open(w+'/workshop.txt',encoding='utf-8').read().splitlines() if l.startswith('description=')]
b=open(w+'/description.bbcode',encoding='utf-8').read().rstrip('\r\n').splitlines()
sys.exit(d!=b)
PY
# PZ's uploader joins the description= lines with LF and appends about 50 characters (Workshop ID and Mod ID);
# Steam cuts descriptions at 8000 characters. Keep a 60-character reserve for that footer.
python3 - "$REPO/workshop" <<'PY' || fail "Workshop description too long, shorten workshop/description.bbcode and workshop.txt"
import sys; w=sys.argv[1]
d=[l[12:] for l in open(w+'/workshop.txt',encoding='utf-8').read().splitlines() if l.startswith('description=')]
n=len('\n'.join(d))
if n+60>8000:
    print(f"workshop.sh: description is {n} characters joined; with the ~60-character footer it exceeds Steam's 8000 (limit for the text: 7940)", file=sys.stderr)
    sys.exit(1)
PY
grep -q '^id=' workshop/workshop.txt && echo "workshop.sh: note: workshop.txt has an id= line (updates that item)" >&2
# The game's upload screen preselects this visibility, and the upload applies it to the item on Steam.
tr -d '\r' < workshop/workshop.txt | grep -qx 'visibility=public' || echo "workshop.sh: note: workshop.txt is not visibility=public (the upload sets the item to that visibility)" >&2

if [ -e "$TARGET" ]; then
    [ -d "$TARGET" ] || fail "target exists and is not a folder: $TARGET"
    [ -z "$(ls -A "$TARGET")" ] || fail "target folder is not empty: $TARGET"
fi
mkdir -p "$TARGET"
TARGET=$(cd "$TARGET" && pwd)
case "$TARGET/" in "$REPO"/*) fail "target must be outside the repository" ;; esac

n=0
while IFS= read -r -d '' f; do
    case "$f" in
        *.md|*/README*|*.sh|*.py|*.java|*.bak|*.orig|*/.*) echo "  skip $f"; continue ;;
        "$JAR") continue ;;
    esac
    [ -L "$f" ] && fail "symlink in Contents: $f"
    mkdir -p "$TARGET/$(dirname "$f")"
    cp -p "$f" "$TARGET/$f"
    n=$((n + 1))
done < <(git ls-files -z -- "$MOD")

mkdir -p "$TARGET/$(dirname "$JAR")"
git show "HEAD:$JAR" > "$TARGET/$JAR"
cp -p workshop/workshop.txt "$TARGET/workshop.txt"
cp -p workshop/preview.png "$TARGET/preview.png"

echo "workshop.sh: $n tracked files + jar + workshop.txt + preview.png -> $TARGET"
echo "  commit $(git rev-parse --short HEAD), jar sha256 $(sha256sum "$TARGET/$JAR" | cut -c1-12)"

if [ -n "${CHECK:-}" ]; then
    bash -c "$CHECK \"\$1\"" check "$TARGET" || fail "check failed for $TARGET: $CHECK"
fi

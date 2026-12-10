#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# copy.sh <n> prepare|restore|check|install-pack [ref]|start|stop|status
# Manages test copy <n> of the game (a numbered folder under DCN_COPIES, started with -cachedir). It never touches
# the player's own game folder and never sends anything to the Steam Workshop.
#
#   prepare             Backs up everything this script changes in the copy (once: an existing backup is kept), with an
#                       md5 list, then sets the copy up for testing: mod list (TW=1 with True Weathers, the default;
#                       TW=0 without), the Viewpoint settings of dev/viewpoint-baseline.properties, Viewpoint dev=true
#                       (hot reload of shaders), a 1600x900 window, True Weathers' breath off, and the pack of this
#                       repository (as install-pack).
#   install-pack [ref]  Installs the mod from this repository into the copy's Workshop/DeadCountyNights and
#                       viewpoint-shaderpacks/DeadCountyNights, and approves its jar in the copy's own ZombieBuddy
#                       settings. Without ref: the tracked files of the working tree as they are now. With ref (HEAD,
#                       a tag, a commit): that commit. While the copy runs only the shaders are replaced (Viewpoint
#                       reloads them); the jar and Lua need the copy closed.
#   restore             Puts the backup back, checks md5 and, when it matches, deletes the backup.
#   check               Compares the copy with the backup's md5 list.
#   start               Starts the copy (lib.sh start_copy: game limit, 1600x900 window, focus guard, loads the save).
#   stop                Closes this copy, by the PID in its pid.txt only.
#   status              Running or not, how many games run, and for a running copy what it has loaded.
#
# The backup lives in DCN_BACKUPS/<n>/ (dev/local.env). prepare, restore and a full install-pack refuse while the copy
# runs.
set -u
. "$(dirname "$0")/lib.sh"
[ $# -ge 2 ] || die "usage: copy.sh <n> prepare|restore|check|install-pack [ref]|start|stop|status"
copy_use "$1"; CMD=$2; REF=${3:-}
dcn_env DCN_BACKUPS DCN_COPIES
B=$DCN_BACKUPS/$N/before; MD5=$DCN_BACKUPS/$N/before.md5
WORLD=${DCN_WORLD:-demo}
FILES="mods/default.txt viewpoint-live.properties options.ini viewpoint.properties latestSave.ini pid.txt Lua/ModOptions.ini"
OPTIONAL="viewpoint-tuning.properties ${DCN_EXTRA_PACK_FILES:-}"

sums() { ( cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 md5sum ); }
# collect <dir>: a copy of everything this script may change
collect() {
    local f
    mkdir -p "$1/files"
    for f in $FILES; do cp "$Z/$f" "$1/files/$(echo "$f" | tr / _)" || return 1; done
    for f in $OPTIONAL; do [ -f "$Z/$f" ] && cp "$Z/$f" "$1/files/$(echo "$f" | tr / _)"; done
    cp -r "$Z/zbcfg" "$1/zbcfg" || return 1
    [ -d "$G_PACK" ] && cp -r "$G_PACK" "$1/shaderpack"
    [ -d "$Z/Workshop/DeadCountyNights" ] && cp -r "$Z/Workshop/DeadCountyNights" "$1/workshop"
    [ -d "$Z/Saves/Sandbox/$WORLD" ] && cp -r "$Z/Saves/Sandbox/$WORLD" "$1/save"
    return 0
}
not_running() { copy_alive && die "copy $N runs (PID $(copy_pid)): close it first (copy.sh $N stop)"; return 0; }

# stage <dir> [ref]: the Workshop folder layout of the mod in <dir>: Contents/, workshop.txt, preview.png
stage() {
    local d=$1 ref=${2:-}
    if [ -n "$ref" ]; then
        git -C "$REPO" archive "$ref" Contents workshop/workshop.txt workshop/preview.png | tar -x -C "$d" || return 1
        mv "$d/workshop/workshop.txt" "$d/workshop/preview.png" "$d/" && rmdir "$d/workshop"
        echo "pack: commit $(git -C "$REPO" rev-parse --short "$ref")"
    else
        ( cd "$REPO" && git ls-files -z -- Contents | rsync -a --from0 --files-from=- ./ "$d/" ) || return 1
        cp "$REPO/workshop/workshop.txt" "$REPO/workshop/preview.png" "$d/"
        echo "pack: working tree at $(git -C "$REPO" rev-parse --short HEAD)$(git -C "$REPO" diff --quiet HEAD -- Contents || echo ' + uncommitted changes')"
    fi
    [ -f "$d/$MOD_REL/42/mod.info" ] && [ -f "$d/$PACK_REL/shaders/oc_grade.frag" ] && [ -s "$d/$JAR_REL" ]
}
approve_jar() {
    local h; h=$(sha256sum "$Z/Workshop/DeadCountyNights/$JAR_REL" | cut -d' ' -f1)
    python3 - "$Z/zbcfg/mod_approvals.json" "$h" <<'PY'
import json, sys
f, h = sys.argv[1], sys.argv[2]
d = json.load(open(f))
if not any(m.get('id') == 'DeadCountyNights' and m.get('jar_hash') == h and m.get('decision') for m in d['mods']):
    d['mods'].append({'id': 'DeadCountyNights', 'jar_hash': h, 'decision': True})
    json.dump(d, open(f, 'w'), indent=2)
    print('jar approved in the copy:', h[:16])
else:
    print('jar already approved:', h[:16])
PY
}
install_pack() {
    local t rc=0; t=$(mktemp -d)
    stage "$t" "$REF" || { rm -rf "$t"; die "could not stage the pack${REF:+ from $REF}"; }
    if copy_alive; then
        echo "copy $N runs: only the shaders are replaced (hot reload)"
        cmp -s "$t/$JAR_REL" "$Z/Workshop/DeadCountyNights/$JAR_REL" || echo "NOTE: the jar differs from the installed one: close the copy and install again"
        diff -rq "$t/$MOD_REL/42/media/lua" "$Z/Workshop/DeadCountyNights/$MOD_REL/42/media/lua" >/dev/null 2>&1 \
            || echo "NOTE: the Lua files differ from the installed ones: close the copy and install again"
        shaders_put "$t/$PACK_REL/shaders" || rc=1
    else
        mkdir -p "$Z/Workshop/DeadCountyNights" "$G_PACK"
        rsync -rt --delete "$t/" "$Z/Workshop/DeadCountyNights/" && rsync -rt --delete "$t/$PACK_REL/" "$G_PACK/" || rc=1
        approve_jar || rc=1
        diff -rq "$t" "$Z/Workshop/DeadCountyNights" >/dev/null && diff -rq "$t/$PACK_REL" "$G_PACK" >/dev/null \
            && echo "installed, jar sha256 $(sha256sum "$Z/Workshop/DeadCountyNights/$JAR_REL" | cut -c1-16)" || rc=1
    fi
    echo "shaders md5 $(sums "$G_SH" | md5sum | cut -c1-12)"
    rm -rf "$t"; return $rc
}
# set_keys <properties file> <key=value>...: set those keys in place (line ends kept), append the missing ones
set_keys() {
    python3 - "$@" <<'PY'
import sys
f, kv = sys.argv[1], dict(a.split('=', 1) for a in sys.argv[2:])
s = open(f, encoding='utf-8', errors='surrogateescape', newline='').read()
nl = '\r\n' if '\r\n' in s else '\n'
lines = s.split(nl); seen = set()
for i, l in enumerate(lines):
    k = l.split('=', 1)[0]
    if '=' in l and k in kv: lines[i] = k + '=' + kv[k]; seen.add(k)
tail = [k + '=' + v for k, v in kv.items() if k not in seen]
if tail:
    while lines and lines[-1] == '': lines.pop()
    lines += tail + ['']
open(f, 'w', encoding='utf-8', errors='surrogateescape', newline='').write(nl.join(lines))
PY
}
setup() {
    local list m f base
    base=${DCN_MODS_BASE:-ZombieBuddy Viewpoint PZVoxelStudioViewpoint}
    [ "${TW:-1}" = 1 ] && base="$base ${DCN_MODS_TW:-ViewpointTrueWeathers ViewpointTrueWeathersGameplay}"
    list=""; for m in $base DeadCountyNights; do list="$list    mod = $m,\n"; done
    # shellcheck disable=SC2059
    printf "VERSION = 1,\n\nmods\n{\n$list}\n\nmaps\n{\n}\n" > "$Z/mods/default.txt"
    echo "mods: $(grep 'mod =' "$Z/mods/default.txt" | tr -d ' ,' | cut -d= -f2 | tr '\n' ' ')"
    # shellcheck disable=SC2046
    set_keys "$Z/viewpoint-live.properties" $(grep -v '^#' "$DEV_DIR/viewpoint-baseline.properties" | grep '=') || return 1
    for f in ${DCN_EXTRA_PACK_FILES:-}; do [ -f "$Z/$f" ] && set_keys "$Z/$f" graphics.pack=DeadCountyNights; done
    set_keys "$Z/viewpoint.properties" dev=true
    set_keys "$Z/options.ini" width=1600 height=900 fullScreen=false borderless=false
    sed -i 's/^tickbox|ViewpointTrueWeathers|breath|true/tickbox|ViewpointTrueWeathers|breath|false/' "$Z/Lua/ModOptions.ini"
    echo "viewpoint: $(grep -a -E '^(graphics.pack|pack.DeadCountyNights.ocLook|pack.DeadCountyNights.ocHdr)=' "$Z/viewpoint-live.properties" | tr -d '\r' | tr '\n' ' ')$(grep -a '^dev=' "$Z/viewpoint.properties" | tr -d '\r')"
    echo "window: $(grep -a -E '^(width|height|fullScreen|borderless)=' "$Z/options.ini" | tr -d '\r' | tr '\n' ' ')"
    window_ok
}
check() {
    local t rc=0; t=$(mktemp -d)
    [ -f "$MD5" ] || { rm -rf "$t"; die "no backup of copy $N ($MD5)"; }
    collect "$t/b" && sums "$t/b" > "$t/now.md5"
    if cmp -s "$MD5" "$t/now.md5"; then echo "copy $N = backup (md5 equal, $(wc -l < "$t/now.md5") files)"
    else echo "copy $N DIFFERS from the backup ($(diff "$MD5" "$t/now.md5" | grep -c '^[<>]') lines):"; diff "$MD5" "$t/now.md5" | head; rc=1; fi
    rm -rf "$t"; return $rc
}

case $CMD in
prepare)
    not_running
    if [ -d "$B" ]; then echo "backup of copy $N exists, kept ($B)"
    else
        mkdir -p "$DCN_BACKUPS/$N"
        collect "$B.tmp" && sums "$B.tmp" > "$MD5" && mv "$B.tmp" "$B" || die "backup failed, copy $N not changed"
        echo "backup: $(wc -l < "$MD5") files in $B"
    fi
    setup || die "set-up failed"
    install_pack ;;
install-pack)
    [ -f "$MD5" ] || die "no backup of copy $N: run prepare first"
    install_pack ;;
restore)
    not_running
    [ -d "$B" ] && [ -f "$MD5" ] || die "no backup of copy $N"
    # the copy's save and settings are deleted below: only with a backup that still matches its own md5 list
    sums "$B" | cmp -s - "$MD5" || die "the backup of copy $N does not match its md5 list ($MD5): nothing changed"
    for f in $FILES $OPTIONAL; do s=$B/files/$(echo "$f" | tr / _); [ -f "$s" ] && cp "$s" "$Z/$f"; done
    rm -rf "$G_PACK" "$Z/Workshop/DeadCountyNights" "$Z/Saves/Sandbox/$WORLD" "$Z/zbcfg"
    cp -r "$B/zbcfg" "$Z/zbcfg"
    [ -d "$B/shaderpack" ] && cp -r "$B/shaderpack" "$G_PACK"
    [ -d "$B/workshop" ] && cp -r "$B/workshop" "$Z/Workshop/DeadCountyNights"
    [ -d "$B/save" ] && cp -r "$B/save" "$Z/Saves/Sandbox/$WORLD"
    if check; then rm -rf "$B" "$MD5"; rmdir "$DCN_BACKUPS/$N" 2>/dev/null; echo "copy $N restored, backup removed"
    else die "copy $N restored but md5 differs: backup kept in $B"; fi ;;
check) check ;;
start) start_copy ;;
stop) stop_copy ;;
status)
    dcn_env DCN_FOCUS_GUARD
    echo "games running: $(games_count) (limit ${DCN_MAX_GAMES:-2}); not ours: $(foreign_games | tr '\n' ' ')"
    echo "backup: $([ -f "$MD5" ] && echo "yes ($B)" || echo no)"
    if copy_alive; then echo "copy $N runs, PID $(copy_pid)"; copy_report; else echo "copy $N is not running"; fi ;;
*) die "unknown command $CMD (prepare|restore|check|install-pack [ref]|start|stop|status)" ;;
esac

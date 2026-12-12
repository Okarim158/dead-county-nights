#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# run.sh <n> <out dir> [id...] [--masks[=ids]] [--dry-run]
# Runs many scenes in one session of the running test copy <n>: every scene in dev/scenes/, or the ids given.
# Shots go to <out dir>/<id>_<step>.png (and .mask<k>.png with --masks), with:
#   variant.txt   tw or notw (whether the copy has True Weathers loaded); compare.py picks the reference numbers by it
#   pack.txt      md5 of the installed shaders, and the commit the repository is at
#   info.txt      the game's conditions at every shot
#   log.txt       what ran, what was skipped, bad shots
# Between steps the number of running games is checked; above the limit the copy is closed and the run stops (exit 9).
# A scene that fails does not stop the others; the exit code is 1 when any scene failed.
#
# A full check takes two runs, one per variant:
#   TW=1 bash dev/copy.sh <n> prepare && bash dev/copy.sh <n> start && bash dev/run.sh <n> <out>/tw
#   bash dev/copy.sh <n> stop && TW=0 bash dev/copy.sh <n> prepare && bash dev/copy.sh <n> start && bash dev/run.sh <n> <out>/notw
set -u
[ $# -ge 2 ] || { echo "usage: run.sh <n> <out dir> [id...] [--masks[=ids]] [--dry-run]" >&2; exit 1; }
NUM=$1; OUT=$2; shift 2
MASKS=no; IDS=""
for a in "$@"; do
    case $a in
        --dry-run) export DCN_DRY=1 ;;
        --masks) MASKS=auto ;;
        --masks=*) MASKS=${a#--masks=}; MASKS=${MASKS//,/ } ;;
        -*) echo "run.sh: unknown option $a" >&2; exit 1 ;;
        *) IDS="$IDS $a" ;;
    esac
done
. "$(dirname "$0")/lib.sh"
copy_use "$NUM"
[ -n "$IDS" ] || IDS=$(cd "$DEV_DIR/scenes" && ls ./*.scene | sed 's|^\./||; s|\.scene$||' | tr '\n' ' ')
for id in $IDS; do [ -f "$DEV_DIR/scenes/$id.scene" ] || die "no scene $id (dev/scenes/$id.scene)"; done
if [ "$DCN_DRY" != 1 ]; then
    copy_alive || die "copy $NUM is not running (start it: bash dev/copy.sh $NUM start)"
    mkdir -p "$OUT"; LOG=$OUT/log.txt
    V=notw; has_tw && V=tw; echo "$V" > "$OUT/variant.txt"
    echo "shaders md5 $( (cd "$G_SH" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 md5sum) | md5sum | cut -c1-12), repository at $(git -C "$REPO" rev-parse --short HEAD)" > "$OUT/pack.txt"
    echo "$(date +%T) run start: copy $NUM, variant $V, scenes:$IDS" | tee -a "$LOG"
fi
fail=""
for id in $IDS; do
    scene_load "$DEV_DIR/scenes/$id.scene" || { fail="$fail $id"; continue; }
    case $MASKS in no) M="" ;; auto) M=${SC_MASKS:-$(mask_ids)} ;; *) M=$MASKS ;; esac
    [ "$MASKS" = auto ] && [ -z "$M" ] && die "--masks: no ids for scene $id (give --masks=1,2, a masks line in the scene, or dev/MASKS.md)"
    limit_watch
    ( scene_run "$DEV_DIR/scenes/$id.scene" "$OUT" "$M" ); rc=$?
    [ "$DCN_DRY" = 1 ] || echo "$(date +%T) scene $id: exit $rc" | tee -a "$LOG"
    [ $rc = 9 ] && { [ -n "$M" ] && mask_set off; echo "run stopped" >&2; exit 9; }
    [ $rc = 0 ] || { fail="$fail $id"; [ -n "$M" ] && mask_set off; }
done
[ "$DCN_DRY" = 1 ] && exit 0
if [ -n "$fail" ]; then echo "$(date +%T) run done, FAILED:$fail" | tee -a "$LOG"; exit 1; fi
echo "$(date +%T) run done, all scenes ran; shots in $OUT" | tee -a "$LOG"

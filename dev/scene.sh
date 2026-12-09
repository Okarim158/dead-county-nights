#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# scene.sh <n> <id> [--masks[=ids]] [--dry-run] [--out <dir>]
# Runs one scene (dev/scenes/<id>.scene) in the running test copy <n>: sets the date, moon, weather, hour and power,
# then for every step of the scene stands in its pose and takes a checked screenshot <out>/<id>_<step>.png.
# The conditions of every shot are appended to <out>/info.txt.
#
#   --masks[=1,3]   after each shot also one shot per mask preview id: <id>_<step>.mask<k>.png. Ids: the list given
#                   here, else the scene's "masks" line, else every id in dev/MASKS.md.
#   --dry-run       print the channel commands (Lua, look, vpshot), waits and file changes; send and touch nothing.
#                   The copy does not have to exist. Both variants are printed, with True Weathers and without;
#                   TW=1 or TW=0 prints one.
#   --out <dir>     where the shots go. Default: DCN_REF_SHOTS/single/<tw|notw>.
# The variant (True Weathers or not) is whatever the running copy has loaded; it is written to <out>/variant.txt.
set -u
[ $# -ge 2 ] || { echo "usage: scene.sh <n> <id> [--masks[=ids]] [--dry-run] [--out <dir>]" >&2; exit 1; }
NUM=$1; ID=$2; shift 2
MASKS=no; OUT=""
while [ $# -gt 0 ]; do
    case $1 in
        --dry-run) export DCN_DRY=1 ;;
        --masks) MASKS=auto ;;
        --masks=*) MASKS=${1#--masks=}; MASKS=${MASKS//,/ } ;;
        --out) OUT=$2; shift ;;
        *) echo "scene.sh: unknown option $1" >&2; exit 1 ;;
    esac
    shift
done
. "$(dirname "$0")/lib.sh"
copy_use "$NUM"
F=$DEV_DIR/scenes/$ID.scene
scene_load "$F" || exit 1
case $MASKS in
    no) MASKS="" ;;
    auto) MASKS=${SC_MASKS:-$(mask_ids)}; [ -n "$MASKS" ] || die "--masks: no ids (give --masks=1,2, a masks line in the scene, or dev/MASKS.md)" ;;
esac
if [ "$DCN_DRY" = 1 ]; then
    for t in ${TW:-1 0}; do TW=$t scene_run "$F" "${OUT:-<out>}" "$MASKS" || exit 1; done
    exit 0
fi
copy_alive || die "copy $NUM is not running (start it: bash dev/copy.sh $NUM start)"
V=notw; has_tw && V=tw
if [ -z "$OUT" ]; then dcn_env DCN_REF_SHOTS; OUT=$DCN_REF_SHOTS/single/$V; fi
mkdir -p "$OUT"; LOG=$OUT/log.txt; echo "$V" > "$OUT/variant.txt"
scene_run "$F" "$OUT" "$MASKS"; rc=$?
[ -n "$MASKS" ] && mask_set off
echo "scene $ID ($V): exit $rc, shots in $OUT"
exit $rc

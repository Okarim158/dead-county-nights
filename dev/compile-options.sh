#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# compile-options.sh [shaders dir]: runs compile.sh once more for every branch of the preprocessor that its own matrix
# (looks x Windows HDR states) does not reach. One axis at a time, not their product: 9 runs of 112 compilations.
#   night model     OC_NIGHT2 = 0 (the night before 2.0) and 1 (the light accounting without the fixed eye)
#   tone curve      Viewpoint's Tone curve given as an option: 0 (Filmic) and 1 (another curve: the night before 2.0)
#   air             "Air and distance effects" off (OPTION_OC_ATMOSPHERE = 0)
#   flashlight      "Night: Flashlight reach" Short and Long
#   exposure        Viewpoint's Exposure given as an option (OPTION_EXPOSURE)
#   all options     every numeric option of the pack defined the way Viewpoint defines it, with the value of the
#                   shader's own fallback (the list is read from the "#ifndef OPTION_OC_X / #define OPTION_OC_X v"
#                   pairs in the shaders), plus Exposure and the Filmic tone curve
# A compilation offline does not replace a start of the game: the driver and Viewpoint have the last word.
# Needs what compile.sh needs. Exit code 0 when every run compiled, 1 otherwise.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
D=${1:-$REPO/$PACK_REL/shaders}
[ -f "$D/oc_grade.frag" ] || die "no oc_grade.frag in $D"

ALL=$(python3 - "$D" <<'PY'
import glob, re, sys
skip = {'OPTION_OC_LOOK', 'OPTION_OC_HDR', 'OPTION_OC_LOOK_DEFAULT', 'OPTION_OC_HDR_AUTO', 'OPTION_OC_FLASH_REACH_SHORT'}
out = {}
for f in sorted(glob.glob(sys.argv[1] + '/*.frag') + glob.glob(sys.argv[1] + '/lib/*.glsl')):
    lines = open(f, encoding='utf-8').read().split('\n')
    for i, line in enumerate(lines[:-1]):
        m = re.match(r'\s*#ifndef (OPTION_OC_\w+)\s*$', line)
        if not m or m.group(1) in skip: continue
        v = re.match(r'\s*#define ' + m.group(1) + r'\s+(-?[0-9.]+)\s*$', lines[i + 1])
        if v: out[m.group(1)] = v.group(1)
print(' '.join('%s=%s' % kv for kv in sorted(out.items())))
PY
) || die "could not read the options from the shaders"
[ -n "$ALL" ] || die "no numeric options found in $D"

REACH="OPTION_OC_FLASH_REACH_SHORT=0 OPTION_OC_FLASH_REACH_MEDIUM=1 OPTION_OC_FLASH_REACH_LONG=2"
rc=0; n=0
run() {     # run <label> <defines>
    local out
    n=$((n + 1))
    if out=$(DEFINES="$2" bash "$HERE/compile.sh" "$D" 2>&1); then
        echo "$1: OK"
    else
        echo "$1: FAILED"; echo "$out" | head -12; rc=1
    fi
}
run "night model 0 (before 2.0)"      "OC_NIGHT2=0"
run "night model 1"                   "OC_NIGHT2=1"
run "tone curve 0 (Filmic) as option" "OPTION_TONE_CURVE=0"
run "tone curve 1 as option"          "OPTION_TONE_CURVE=1"
run "air and distance effects off"    "OPTION_OC_ATMOSPHERE=0"
run "flashlight reach Short"          "$REACH OPTION_OC_FLASH_REACH=0"
run "flashlight reach Long"           "$REACH OPTION_OC_FLASH_REACH=2"
run "Viewpoint's Exposure as option"  "OPTION_EXPOSURE=1.0"
run "all options defined ($(echo "$ALL" | wc -w) of the pack's)" "$ALL OPTION_EXPOSURE=1.0 OPTION_TONE_CURVE=0"
if [ $rc = 0 ]; then echo "compile-options: OK ($n runs x 112 compilations)"; else echo "compile-options: FAILED"; fi
exit $rc

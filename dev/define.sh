#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# define.sh <n> <NAME> <value|off|default>: a developer switch of oc_grade.frag in test copy <n>.
# Puts the line "#define NAME value" after the #version line of oc_grade.frag in the pack INSTALLED in the copy (below
# the mask preview's line when there is one), or removes it (default; off too, for a switch the shader leaves off).
# The repository's file is not touched. With dev=true Viewpoint reloads the shader at once; when the copy runs, the
# script waits for the reload and fails if the shader did not compile. Installing the pack again (copy.sh install-pack)
# removes every such line.
# OC_NIGHT2, the night's model, is on in the shader since 2.0 (stage 2), so for it "off" writes "#define OC_NIGHT2 0":
# Example: bash dev/define.sh 4 OC_NIGHT2 off    (off: the night as before 2.0; 1: the night by the light accounting;
#                                               2 or default: also one night with and without power, at the exposure
#                                               of a lamp-free frame - what the pack ships)
# Check a switch offline first: DEFINES="OC_NIGHT2=0" bash dev/compile.sh
set -u
. "$(dirname "$0")/lib.sh"
[ $# = 3 ] || die "usage: define.sh <n> <NAME> <value|off|default>"
copy_use "$1"
define_set "$2" "$3" || exit 1
if [ "$DCN_DRY" != 1 ]; then
    echo "copy $N: $(sed -n '/^#version/{n;p;n;p;n;p;q}' "$G_SH/oc_grade.frag" | tr -d '\r' | grep '^#define' | tr '\n' ';')"
fi

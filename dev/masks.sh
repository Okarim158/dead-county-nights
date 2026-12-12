#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# masks.sh <n> <id|off>: the mask preview in test copy <n>.
# Puts the line "#define OC_DEBUG <id>" right after the #version line of oc_grade.frag in the pack INSTALLED in the
# copy (viewpoint-shaderpacks/DeadCountyNights/shaders), or removes it (off). The repository's file is not touched.
# With dev=true in the copy's viewpoint.properties Viewpoint reloads the shader at once; when the copy runs, the script
# waits for the reload and fails if the shader did not compile. Without the define the shader is the released one.
# The ids are listed in dev/MASKS.md. Check a preview offline first: DEFINES="OC_DEBUG=<id>" bash dev/compile.sh
set -u
. "$(dirname "$0")/lib.sh"
[ $# = 2 ] || die "usage: masks.sh <n> <id|off>"
copy_use "$1"
mask_set "$2" || exit 1
if [ "$DCN_DRY" != 1 ]; then
    L=$(sed -n '/^#version/{n;p;q}' "$G_SH/oc_grade.frag" | tr -d '\r')
    case "$L" in "#define OC_DEBUG "*) echo "copy $N: $L" ;; *) echo "copy $N: mask preview off" ;; esac
fi

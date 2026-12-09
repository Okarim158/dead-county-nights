#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# option.sh <n> <option> <value|default>: one of the pack's options (ocLowMist, ocSunRays, ocAtmosphere, ocStars,
# ocLook, ocHdr ...) in the Viewpoint settings of test copy <n>, never in the player's own game folder.
# Writes pack.DeadCountyNights.<option>=<value> into the copy's viewpoint-live.properties, and into each file of
# DCN_EXTRA_PACK_FILES that already has that key. The value is checked against the option's declaration in
# pack.properties: a number inside its range, one of its values, or true/false; "default" is the pack's default.
# Viewpoint reads these settings only when the game starts and writes its own over the file later, so the copy must
# be closed: the new value applies at its next start. Running copies are refused. copy.sh prepare puts every option
# back to dev/viewpoint-baseline.properties; copy.sh restore puts back the copy's own settings.
# Example: bash dev/copy.sh 4 stop; bash dev/option.sh 4 ocLowMist 1.0; bash dev/copy.sh 4 start
# DCN_DRY=1 only checks the value and prints what would be written.
set -u
. "$(dirname "$0")/lib.sh"
[ $# = 3 ] || die "usage: option.sh <n> <option> <value|default>"
copy_use "$1"
option_set "$2" "$3" || exit 1
[ "$DCN_DRY" = 1 ] || echo "copy $N: applies at its next start (bash dev/copy.sh $N start); check it on a screenshot"

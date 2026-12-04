#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds the Java part of Dead County Nights (package deadcountynights: pack installer + Viewpoint patches) into
# Contents/mods/DeadCountyNights/42/media/java/client/DeadCountyNights.jar (mod.info: javaJarFile + javaPkgName).
# Needs a JDK 25 or newer (javac on PATH, or JDK=<jdk folder>), the ZombieBuddy jar and the game's projectzomboid.jar
# (for LWJGL's OpenGL classes) to compile against (compile time only, neither is packed):
#   JDK=/path/to/jdk ZB=/path/to/ZombieBuddy.jar PZJAR=/path/to/projectzomboid.jar bash java/build.sh
set -e
D=$(cd "$(dirname "$0")" && pwd)
ZB=${ZB:?set ZB to the ZombieBuddy jar (compile-time only)}
PZJAR=${PZJAR:?set PZJAR to projectzomboid.jar from the game folder (compile-time only, for LWJGL)}
BIN=${JDK:+$JDK/bin/}
OUT=$D/../Contents/mods/DeadCountyNights/42/media/java/client/DeadCountyNights.jar
B=$D/build
rm -rf "$B" && mkdir -p "$B/classes" "$(dirname "$OUT")"
"${BIN}javac" --release 25 -encoding UTF-8 -Xlint:all -cp "$ZB:$PZJAR" -d "$B/classes" \
    "$D"/src/deadcountynights/*.java "$D"/src/deadcountynights/patches/*.java
printf 'Manifest-Version: 1.0\r\nCreated-By: Dead County Nights\r\n\r\n' > "$B/MANIFEST.MF"
rm -f "$OUT"
"${BIN}jar" cfm "$OUT" "$B/MANIFEST.MF" -C "$B/classes" deadcountynights
rm -rf "$B"
echo "DeadCountyNights.jar $(sha256sum "$OUT" | cut -c1-12), classes: $(unzip -l "$OUT" | grep -c '\.class$')"

#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# compile.sh [shaders dir]: compiles every variant of the pack's seven passes with glslangValidator: 112 compilations
# = 7 passes x 4 looks x 4 Windows HDR states. Default folder: the shaders of this repository.
#
# For each compilation the pass is flattened (#include lines inlined from the given folder, and from Viewpoint 0.1.7's
# own lib/ when the pack does not ship the file) and the option defines are put right after #version, as Viewpoint does:
#   look:  OPTION_OC_LOOK = 0..3 (Default, Silent County, Kinder Nights, Blackout)
#   HDR:   "-" = no OPTION_OC_HDR defines at all (the shader's own fallback), 0 = Auto, 1 = On, 2 = Off
#
# DEFINES="NAME=VALUE NAME2=VALUE2"   extra #define lines put right after #version in every pass, e.g. the mask
#                                     preview: DEFINES="OC_DEBUG=3" bash dev/compile.sh
# Needs DCN_GLSLANG and DCN_VP_SHADERS in dev/local.env. Temporary files go to the system's temp folder.
# Exit code 0 when everything compiled, 1 otherwise (the first lines of each failure are printed).
set -u
. "$(dirname "$0")/lib.sh"
dcn_env DCN_GLSLANG DCN_VP_SHADERS
D=${1:-$REPO/$PACK_REL/shaders}
[ -f "$D/oc_grade.frag" ] || die "no oc_grade.frag in $D"
[ -x "$DCN_GLSLANG" ] || die "DCN_GLSLANG is not an executable: $DCN_GLSLANG"
[ -d "$DCN_VP_SHADERS/lib" ] || die "DCN_VP_SHADERS has no lib/ folder: $DCN_VP_SHADERS"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
PASSES="oc_grade.frag oc_air.frag oc_frame.frag oc_sky.frag oc_glow.frag oc_glow_h.frag oc_glow_v.frag"

# one python run writes all the flattened variants: <T>/<look><hdr>-<pass>
# shellcheck disable=SC2086
python3 - "$D" "$DCN_VP_SHADERS" "$T" "${DEFINES:-}" $PASSES <<'PY' || die "could not flatten the shaders"
import os, re, sys
D, V, T, extra = sys.argv[1] + '/', sys.argv[2] + '/', sys.argv[3], sys.argv[4]
def inl(path, seen):
    res = []
    for line in open(path, encoding='utf-8'):
        m = re.match(r'\s*#include "(.+)"', line)
        if m:
            if m.group(1) not in seen:
                seen.add(m.group(1)); p = D + m.group(1)
                res.append(inl(p if os.path.exists(p) else V + m.group(1), seen))
        else:
            res.append(line)
    return ''.join(res)
ex = ''
for d in extra.replace(';', ' ').split():
    k, _, v = d.partition('=')
    ex += '#define %s %s\n' % (k, v) if v else '#define %s\n' % k
for name in sys.argv[5:]:
    s = inl(D + name, set())
    if not s.startswith('#version'): sys.exit('%s: the first line is not #version' % name)
    i = s.index('\n') + 1
    for L in '0123':
        for H in '-012':
            d = ex + ('#define OPTION_OC_LOOK_DEFAULT 0\n#define OPTION_OC_LOOK_SILENT 1\n#define OPTION_OC_LOOK_KINDER 2\n'
                      '#define OPTION_OC_LOOK_BLACKOUT 3\n#define OPTION_OC_LOOK %s\n' % L)
            if H != '-':
                d += ('#define OPTION_OC_HDR %s\n#define OPTION_OC_HDR_AUTO 0\n#define OPTION_OC_HDR_ON 1\n'
                      '#define OPTION_OC_HDR_OFF 2\n' % H)
            open('%s/%s%s-%s' % (T, L, H, name), 'w', encoding='utf-8').write(s[:i] + d + s[i:])
PY

rc=0; n=0; bad=0
for f in $PASSES; do
    for L in 0 1 2 3; do
        for H in - 0 1 2; do
            n=$((n + 1))
            if ! "$DCN_GLSLANG" -S frag "$T/$L$H-$f" > "$T/log" 2>&1; then
                echo "$f look $L hdr $H: FAILED"; grep -v "^$T" "$T/log" | head -6; rc=1; bad=$((bad + 1))
            fi
        done
    done
done
if [ $rc = 0 ]; then
    echo "compile ${D#"$REPO"/}: OK ($n compilations: 7 passes x 4 looks x 4 HDR states${DEFINES:+, DEFINES=$DEFINES})"
else
    echo "compile ${D#"$REPO"/}: $bad of $n FAILED"
fi
exit $rc

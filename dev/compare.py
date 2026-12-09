#!/usr/bin/env python3
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
"""compare.py: numbers from scene screenshots, and their comparison against a reference with tolerances.

    python3 dev/compare.py <reference> <new> [--quiet]
    python3 dev/compare.py --record <shots dir> [--name NAME]

<reference> and <new> are folders. A folder with screenshots (*.png, as scene.sh and run.sh write them) is measured;
a folder with number files (*.txt, as --record writes them, e.g. dev/reference/tw) is read. So a new run can be
compared with the tracked numbers when the full reference screenshots are not at hand.

What is measured, per screenshot <scene>_<step>.png:
  - in the whole frame ("frame") and in every named field the scene file gives that step (a rectangle in fractions of
    the frame): mean brightness "luma" (Rec. 709, 0..255) and the mean colour "r", "g", "b" (0..255)
  - "grid": mean luma in each cell of an 8 x 6 grid over the frame; the comparison reports the worst cell, so a local
    change outside the named fields still shows
and per mask preview screenshot <scene>_<step>.mask<k>.png, in the frame and in the same fields:
  - "cover_r", "cover_g", "cover_b": the share of pixels (%) whose red, green or blue channel is above half, and
    "mean_r", "mean_g", "mean_b": the mean of that channel in % (dev/MASKS.md: each channel of a view is one mask, 0..1)

Tolerances (a row is flagged "!" when |new - reference| is above its tolerance):
  luma   max(luma, luma_rel * reference)      defaults 1.5 and 0.04
  r g b  max(rgb, rgb_rel * reference)        defaults 2.0 and 0.05
  grid   max(grid, grid_rel * reference)      defaults 4.0 and 0.10, per cell
  cover, mean (masks)  mask                   default 2.0 (percentage points)
A scene overrides them with a line "tolerance luma=2 rgb_rel=0.08 ..."; a field line may end with luma=, rgb=, mask=.
Screenshots that match no scene file are still compared (frame and grid, default tolerances).

Exit code: 0 nothing above tolerance, 1 something above tolerance or a reference screenshot missing in <new>,
2 wrong usage or nothing to compare.

--record measures <shots dir> and writes one small text file per scene into dev/reference/<NAME>/ (NAME defaults to
the content of <shots dir>/variant.txt: tw or notw). Those files are tracked by git; the screenshots are not.

Needs numpy and Pillow. When this interpreter lacks them, the script runs itself again with DCN_PYTHON from
dev/local.env.
"""
import glob
import os
import re
import sys

DEV = os.path.dirname(os.path.abspath(__file__))
try:
    import numpy as np
    from PIL import Image
except ImportError:
    py = None
    env = os.environ.get('DCN_ENV', os.path.join(DEV, 'local.env'))
    if os.path.exists(env) and not os.environ.get('DCN_COMPARE_REEXEC'):
        m = re.search(r'^DCN_PYTHON=(.+)$', open(env, encoding='utf-8').read(), re.M)
        py = m.group(1).strip().strip('\'"') if m else None
    if not py:
        sys.exit('compare.py: numpy and Pillow are needed; set DCN_PYTHON in dev/local.env to a python that has them')
    os.environ['DCN_COMPARE_REEXEC'] = '1'
    os.execv(py, [py] + sys.argv)

LUM = np.array([0.2126, 0.7152, 0.0722])
GRID = (8, 6)
DEFAULTS = dict(luma=1.5, luma_rel=0.04, rgb=2.0, rgb_rel=0.05, grid=4.0, grid_rel=0.10, mask=2.0)
SHOT = re.compile(r'^(?P<stem>.+?)(?:\.mask(?P<mask>\d+))?\.png$')


class Scene:
    """Fields and tolerances of one dev/scenes/<id>.scene file."""

    def __init__(self, path):
        self.tol = dict(DEFAULTS)
        self.steps = []
        self.fields = {}      # step -> [(name, (x0, y0, x1, y1), {overrides})]
        for line in open(path, encoding='utf-8'):
            p = line.split()
            if not p or p[0].startswith('#'):
                continue
            if p[0] == 'tolerance':
                for kv in p[1:]:
                    k, v = kv.split('=', 1)
                    if k not in DEFAULTS:
                        sys.exit('%s: unknown tolerance %s' % (path, k))
                    self.tol[k] = float(v)
            elif p[0] == 'step':
                self.steps.append(p[1])
            elif p[0] == 'field':
                box = tuple(float(v) for v in p[3:7])
                if len(box) != 4 or not (0 <= box[0] < box[2] <= 1 and 0 <= box[1] < box[3] <= 1):
                    sys.exit('%s: field %s %s: need x0 y0 x1 y1 as fractions, x0 < x1, y0 < y1' % (path, p[1], p[2]))
                over = {k: float(v) for k, v in (kv.split('=', 1) for kv in p[7:])}
                self.fields.setdefault(p[1], []).append((p[2], box, over))


def load_scenes():
    return {os.path.basename(f)[:-6]: Scene(f) for f in glob.glob(os.path.join(DEV, 'scenes', '*.scene'))}


def scene_of(stem, scenes):
    """(scene id, step) of a screenshot stem '<id>_<step>', or (None, None)."""
    sid, _, step = stem.partition('_')
    if sid in scenes and step in scenes[sid].steps:
        return sid, step
    return None, None


def measure(path, stem, mask, scenes):
    """{(field, metric): value} for one screenshot; 'grid' holds a tuple of cell means."""
    a = np.asarray(Image.open(path).convert('RGB')).astype(float)
    h, w, _ = a.shape
    sid, step = scene_of(stem, scenes)
    boxes = [('frame', (0.0, 0.0, 1.0, 1.0))]
    if sid:
        boxes += [(n, b) for n, b, _ in scenes[sid].fields.get(step, []) + scenes[sid].fields.get('*', [])]
    out = {}
    for name, (x0, y0, x1, y1) in boxes:
        c = a[int(y0 * h):max(int(y1 * h), int(y0 * h) + 1), int(x0 * w):max(int(x1 * w), int(x0 * w) + 1)]
        if mask is None:
            out[(name, 'luma')] = float((c @ LUM).mean())
            for i, ch in enumerate('rgb'):
                out[(name, ch)] = float(c[..., i].mean())
        else:
            for i, ch in enumerate('rgb'):
                out[(name, 'cover_' + ch)] = float((c[..., i] > 127).mean() * 100)
                out[(name, 'mean_' + ch)] = float(c[..., i].mean() / 2.55)
    if mask is None:
        L = a @ LUM
        gx, gy = GRID
        out[('frame', 'grid')] = tuple(float(L[r * h // gy:(r + 1) * h // gy, c * w // gx:(c + 1) * w // gx].mean())
                                       for r in range(gy) for c in range(gx))
    return out


def read_dir(d, scenes):
    """{shot name: {(field, metric): value}} from a folder of screenshots, or of number files."""
    pngs = sorted(glob.glob(os.path.join(d, '*.png')))
    res = {}
    if pngs:
        for f in pngs:
            m = SHOT.match(os.path.basename(f))
            name = m.group('stem') + ('.mask' + m.group('mask') if m.group('mask') else '')
            res[name] = measure(f, m.group('stem'), m.group('mask'), scenes)
        return res, 'screenshots'
    for f in sorted(glob.glob(os.path.join(d, '*.txt'))):
        for line in open(f, encoding='utf-8'):
            p = line.split()
            if len(p) < 4 or p[0].startswith('#'):
                continue
            v = tuple(float(x) for x in p[3:])
            res.setdefault(p[0], {})[(p[1], p[2])] = v if p[2] == 'grid' else v[0]
    return res, 'numbers'


def tolerance(shot, field, metric, ref, scenes):
    stem = shot.split('.mask')[0]
    sid, step = scene_of(stem, scenes)
    t = scenes[sid].tol if sid else DEFAULTS
    over = {}
    if sid:
        for n, _, o in scenes[sid].fields.get(step, []) + scenes[sid].fields.get('*', []):
            if n == field:
                over = o
    if metric == 'luma':
        return max(over.get('luma', t['luma']), t['luma_rel'] * ref)
    if metric in ('r', 'g', 'b'):
        return max(over.get('rgb', t['rgb']), t['rgb_rel'] * ref)
    if metric == 'grid':
        return max(t['grid'], t['grid_rel'] * ref)
    return over.get('mask', t['mask'])


def compare(ref_dir, new_dir, quiet):
    scenes = load_scenes()
    ref, rk = read_dir(ref_dir, scenes)
    new, nk = read_dir(new_dir, scenes)
    if not ref or not new:
        print('compare.py: nothing to compare (%s: %d shots, %s: %d shots)' % (ref_dir, len(ref), new_dir, len(new)))
        return 2
    print('reference: %s (%s, %d shots)\nnew:       %s (%s, %d shots)' % (ref_dir, rk, len(ref), new_dir, nk, len(new)))
    fmt = '%-1s %-28s %-10s %-8s %8s %8s %8s %7s'
    print(fmt % ('', 'shot', 'field', 'metric', 'ref', 'new', 'diff', 'tol'))
    rows = bad = 0
    missing = []
    for shot in sorted(ref):
        if shot not in new:
            missing.append(shot)
            continue
        for (field, metric), rv in ref[shot].items():
            nv = new[shot].get((field, metric))
            if nv is None:
                print(fmt % ('!', shot, field, metric, '-', 'MISSING', '', ''))
                bad += 1
                continue
            label = metric
            if metric == 'grid':
                if len(rv) != len(nv):
                    print(fmt % ('!', shot, field, metric, '-', 'SIZE', '', ''))
                    bad += 1
                    continue
                # the worst cell: the largest difference relative to its own tolerance
                i = max(range(len(rv)), key=lambda j: abs(nv[j] - rv[j]) / tolerance(shot, field, metric, rv[j], scenes))
                label = 'c%dr%d' % (i % GRID[0], i // GRID[0])
                field, rv, nv = 'grid', rv[i], nv[i]
            tol = tolerance(shot, field if metric != 'grid' else 'frame', metric, rv, scenes)
            d = nv - rv
            over = abs(d) > tol
            rows += 1
            bad += over
            if over or not quiet:
                print(fmt % ('!' if over else '', shot, field, label, '%.2f' % rv, '%.2f' % nv, '%+.2f' % d, '%.2f' % tol))
    for shot in missing:
        print('! %-28s MISSING in the new folder' % shot)
    extra = sorted(set(new) - set(ref))
    if extra:
        print('not in the reference (not compared): ' + ' '.join(extra))
    print('%d values compared, %d above tolerance, %d reference shots missing' % (rows, bad, len(missing)))
    return 1 if bad or missing else 0


def record(shots, name):
    scenes = load_scenes()
    if not name:
        v = os.path.join(shots, 'variant.txt')
        if not os.path.exists(v):
            sys.exit('compare.py --record: give --name NAME (no variant.txt in %s)' % shots)
        name = open(v, encoding='utf-8').read().strip()
    if not re.fullmatch(r'[A-Za-z0-9_.-]+', name):
        sys.exit('compare.py --record: bad name %r' % name)
    res, kind = read_dir(shots, scenes)
    if kind != 'screenshots' or not res:
        sys.exit('compare.py --record: no screenshots in %s' % shots)
    out = os.path.join(DEV, 'reference', name)
    os.makedirs(out, exist_ok=True)
    pack = os.path.join(shots, 'pack.txt')
    head = open(pack, encoding='utf-8').read().strip() if os.path.exists(pack) else 'pack unknown (no pack.txt)'
    groups = {}
    for shot in sorted(res):
        sid = scene_of(shot.split('.mask')[0], scenes)[0] or '_other'
        groups.setdefault(sid, []).append(shot)
    for sid, shots_ in groups.items():
        with open(os.path.join(out, sid + '.txt'), 'w', encoding='utf-8') as f:
            f.write('# reference numbers, variant %s; %s\n# <shot> <field> <metric> <value...>   (written by dev/compare.py --record)\n' % (name, head))
            for shot in shots_:
                for (field, metric), v in res[shot].items():
                    vals = ' '.join('%.2f' % x for x in v) if metric == 'grid' else '%.2f' % v
                    f.write('%s %s %s %s\n' % (shot, field, metric, vals))
        print('wrote %s (%d shots)' % (os.path.relpath(os.path.join(out, sid + '.txt'), os.path.dirname(DEV)), len(shots_)))
    return 0


def main(argv):
    quiet = '--quiet' in argv
    args = [a for a in argv if a != '--quiet']
    if args and args[0] == '--record':
        name = None
        if '--name' in args:
            i = args.index('--name')
            name = args[i + 1] if i + 1 < len(args) else ''
            del args[i:i + 2]
        if len(args) != 2:
            sys.exit('usage: compare.py --record <shots dir> [--name NAME]')
        return record(args[1], name)
    if len(args) != 2 or args[0].startswith('-'):
        print('usage: compare.py <reference> <new> [--quiet]\n       compare.py --record <shots dir> [--name NAME]', file=sys.stderr)
        return 2
    for d in args:
        if not os.path.isdir(d):
            print('compare.py: not a folder: %s' % d, file=sys.stderr)
            return 2
    return compare(args[0], args[1], quiet)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
"""Milky Way glow map for the Dead County Nights shader pack (block OC_MILKY in shaders/oc_sky.frag), computed from
a model of the Galaxy.

No photographs and no third-party maps: for every direction on the sky we sum starlight along the line of sight through
a simple model of the Galaxy, dimmed by the dust lying nearer. Model (values from the textbook description of the
structure of the Galaxy, in kpc):
  - the Sun 8.2 kpc from the centre, 20 pc above the plane;
  - thin star disc: radial scale 3.4 (a more even band along the sky, as in photographs), vertical 0.3 (sech^2), in
    clouds; thick disc: 5%, scales 3.6 and 0.9;
  - barred bulge: an ellipsoid ~1.0 x 0.4 x 0.3 (gaussian), rotated by 27 degrees from the Sun-centre line;
  - glow only from stars further than ~1 kpc (nearer ones are separate stars on the sky);
  - dust: radial scale 3.2, vertical 0.12, in clumps (noise from random waves, fixed seed), ~1 mag/kpc near the
    Sun — it makes the dark lanes (the Great Rift) and hides the centre itself;
  - the Magellanic Clouds as two patches at their places on the sky.
Grid W x H for galactic latitude -B..+B: galactic longitude 180..-180 degrees (increasing to the left), row 0 = -B.
Storage: brightness only, 5 bits in gamma 2.2, six texels per word, chunks of 1024 words (NVIDIA drivers accept at most
about 2048 words in dynamically indexed constant arrays in a shader). The shader adds the colour.

Requires numpy (and Pillow for --preview).
Usage: python3 tools/milky_way.py <oc_sky.frag> [--write] [--preview file.png]
  without --write it only computes and (with --preview) saves an image: the map currently in the shader above the new one.
"""
import re
import sys
import numpy as np

W, H, B = 256, 48, 45.0          # 1.4 x 1.9 degrees per texel, band |b| <= 45 degrees
CHUNK = 1024
R0, ZSUN = 8.2, 0.02
BAR = np.radians(27.0)
SUB = 3                          # subsamples per texel in each direction (smoothing)
SMAX, NS = 22.0, 360             # line-of-sight reach and number of steps
A_V = 1.0 / 1.086                # 1 mag/kpc near the Sun in the plane -> optical depth per kpc
BAND = 0.06                      # mean brightness of the band |b| < 10 deg (linear, 0..1)

rng = np.random.default_rng(20261023)


def waves(n, dmin, dmax, flat=1.0):
    """Random noise waves (fixed seed): directions, wavelengths dmin-dmax kpc, amplitude falling with frequency (1/f);
    flat > 1 flattens the clumps vertically (dust lies in a thin layer: elongated lanes on the sky, not round blobs)."""
    k = rng.normal(size=(n, 3)); k /= np.linalg.norm(k, axis=1, keepdims=True)
    d = np.exp(rng.uniform(np.log(dmin), np.log(dmax), n))
    k *= (2 * np.pi / d)[:, None]
    k[:, 2] *= flat
    a = d ** 0.8; a /= np.sqrt((a ** 2).sum() / 2)
    return k, a, rng.uniform(0, 2 * np.pi, n)


DUST = waves(64, 0.05, 1.0, 5.0)     # dust clumps (near the Sun they give large dark lanes on the sky)
CLOUDS = waves(32, 0.3, 3.0)         # star clouds in the disc (brighter and darker stretches of the band)


def noise(P, f):
    k, a, ph = f
    n = np.zeros(P.shape[:-1])
    for i in range(len(a)):
        n += a[i] * np.cos(P @ k[i] + ph[i])
    return n


def densities(X, Y, Z):
    """Stars and dust at a point (galactocentric frame: X towards the Sun, Z up)."""
    R = np.sqrt(X * X + Y * Y)
    P = np.stack([X, Y, Z], -1)
    thin = np.exp(-(R - R0) / 3.4) / np.cosh(Z / 0.3) ** 2 * np.exp(0.6 * noise(P, CLOUDS) - 0.18)
    thick = 0.05 * np.exp(-(R - R0) / 3.6) * np.exp(-np.abs(Z) / 0.9)
    u = X * np.cos(BAR) + Y * np.sin(BAR)
    v = -X * np.sin(BAR) + Y * np.cos(BAR)
    bulge = 40.0 * np.exp(-0.5 * ((u / 1.0) ** 2 + (v / 0.4) ** 2 + (Z / 0.3) ** 2))
    stars = thin + thick + bulge
    # clumpy dust: exp of noise, ~1 on average
    clumps = np.exp(1.5 * noise(P, DUST) - 0.5 * 1.5 ** 2)
    dust = np.exp(-(R - R0) / 3.2) * np.exp(-np.abs(Z) / 0.12) * clumps
    return stars, dust


def sky():
    xs = (np.arange(W * SUB) + 0.5) / (W * SUB)
    ys = (np.arange(H * SUB) + 0.5) / (H * SUB)
    l = np.radians(180.0 - xs * 360.0)
    b = np.radians(-B + ys * 2 * B)
    L, Bb = np.meshgrid(l, b)                        # [row = b, column = l]
    d = np.stack([np.cos(Bb) * np.cos(L), np.cos(Bb) * np.sin(L), np.sin(Bb)], -1).reshape(-1, 3)
    t = (np.arange(NS) + 0.5) / NS
    s = SMAX * t ** 2                                # denser near the Sun (near dust makes the lanes)
    ds = SMAX * 2 * t / NS
    # the glow is the light of distant stars: those nearer than ~1 kpc are seen as separate stars (drawn by Viewpoint
    # and by our bright stars), so they do not enter the glow — otherwise the band sank in a wide haze up to high latitudes
    far = np.clip((s - 0.4) / 0.8, 0, 1) ** 2 * (3 - 2 * np.clip((s - 0.4) / 0.8, 0, 1))
    out = np.zeros(len(d))
    for i0 in range(0, len(d), 2048):
        dd = d[i0:i0 + 2048]
        p = dd[:, None, :] * s[None, :, None]
        X, Y, Z = R0 - p[..., 0], p[..., 1], p[..., 2] + ZSUN
        stars, dust = densities(X, Y, Z)
        tau = np.cumsum(dust * ds, axis=1) * A_V
        out[i0:i0 + 2048] = (stars * far * np.exp(-tau) * ds).sum(1)
    img = out.reshape(H * SUB, W * SUB)
    # Magellanic Clouds (position on the sky; brightness by eye like the bright parts of the band far from the centre)
    for lc, bc, sl, sb, a in ((280.5, -32.9, 2.5, 2.2, 0.3), (302.8, -44.3, 1.2, 1.0, 0.15)):
        dlon = (np.degrees(L) - (lc - 360.0) + 180.0) % 360.0 - 180.0
        img += a * np.median(img) * 8 * np.exp(-0.5 * ((dlon * np.cos(np.radians(bc)) / sl) ** 2 + ((np.degrees(Bb) - bc) / sb) ** 2))
    return img.reshape(H, SUB, W, SUB).mean((1, 3))


def current(frag):
    """The map currently in the OC_MILKY block (for comparison)."""
    s = open(frag, encoding='utf-8').read()
    block = s[s.index('// >>> OC_MILKY'):s.index('// <<< OC_MILKY')]
    words = [int(x, 16) for x in re.findall(r'0x([0-9a-f]{8})u', block)]
    q = np.array([(w >> (5 * k)) & 31 for w in words for k in range(6)])[:W * H]
    return q.reshape(H, W) / 31.0


def glsl_block(lum):
    q = np.clip(np.round(lum * 31), 0, 31).astype(np.uint32).reshape(-1)
    q = np.concatenate([q, np.zeros((-len(q)) % 6, np.uint32)])
    words = np.zeros(len(q) // 6, np.uint32)
    for k in range(6):
        words |= q[k::6] << (5 * k)
    chunks = [words[i:i + CHUNK] for i in range(0, len(words), CHUNK)]
    parts = []
    for n, ch in enumerate(chunks):
        lines = ['    ' + ', '.join(f'0x{v:08x}u' for v in ch[i:i + 8]) for i in range(0, len(ch), 8)]
        parts.append(f'const uint OC_MILKY_{n}[{len(ch)}] = uint[](\n' + ',\n'.join(lines) + '\n);')
    cases = '\n'.join(f'    {"if" if n == 0 else "else if"} (c == {n}) return OC_MILKY_{n}[k];' for n in range(len(chunks)))
    return f'''// >>> OC_MILKY (generated: python3 tools/milky_way.py; do not edit by hand)
// Dead County Nights - Milky Way glow computed from a model of the Galaxy (disc, barred bulge, clumpy dust;
// no photographs). Grid {W} x {H}: galactic longitude 180..-180 degrees (increasing to the left),
// latitude -{B:.0f}..+{B:.0f} degrees; brightness 5 bits in gamma 2.2, six texels per word, chunks of {CHUNK} words.
const int OC_MILKY_W = {W}, OC_MILKY_H = {H};
const float OC_MILKY_B = {B:.1f};
''' + '\n'.join(parts) + f'''
uint ocMilkyWord(int i) {{
    int c = i / {CHUNK}, k = i - c * {CHUNK};
{cases}
    return 0u;
}}
'''


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    frag = sys.argv[1]
    img = sky()
    # spilled disc light far from the band to zero (in sky photographs that is background; the band must be narrow
    # and contrasty)
    bb = -B + (np.arange(H) + 0.5) * 2 * B / H
    img = np.maximum(img - np.median(img[np.abs(bb) > 20]), 0) ** 1.5
    # brightness as the shader was tuned for (mean of the band |b| < 10 deg in linear light 0.06)
    img *= BAND / img[np.abs(bb) < 10].mean()
    lum = np.clip(img, 0, 1) ** (1 / 2.2)               # stored in gamma: more levels in the dark parts
    if '--preview' in sys.argv:
        from PIL import Image
        old = current(frag)
        pair = np.concatenate([old[::-1], np.ones((2, W)), lum[::-1]], 0)
        Image.fromarray((pair * 255).astype(np.uint8)).resize((W * 4, pair.shape[0] * 4), Image.NEAREST) \
            .save(sys.argv[sys.argv.index('--preview') + 1])
    print(f'mean {lum.mean():.3f}, median {np.median(lum):.3f}, band centre {lum[H // 2 - 2:H // 2 + 2, W // 2 - 10:W // 2 + 10].mean():.3f}')
    if '--write' in sys.argv:
        s = open(frag, encoding='utf-8').read()
        a, z = s.index('// >>> OC_MILKY'), s.index('// <<< OC_MILKY')
        open(frag, 'w', encoding='utf-8').write(s[:a] + glsl_block(lum) + s[z:])
        print('wrote the OC_MILKY block to', frag)


if __name__ == '__main__':
    main()

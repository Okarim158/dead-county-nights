# Tools

Generators for the two data blocks embedded in the shader pack's shaders in
`Contents/mods/DeadCountyNights/common/shaderpacks/DeadCountyNights/shaders/` (`oc_sky.frag` and `oc_grade.frag`).
Both blocks are marked `// >>> ...` / `// <<< ...` in the shader and should not be edited by hand. The pack itself
does not need these scripts. They are here so you can see where the data comes from and rebuild it.

## `milky_way.py`: Milky Way glow

Computes the Milky Way brightness map from a simple model of our Galaxy. It uses no photographs and no third-party
sky maps. For every direction on the sky it sums starlight along the line of sight through a thin and a thick star
disc and a barred bulge, dimmed by clumpy dust lying nearer. The dust produces the dark lanes, such as the Great Rift.
The Magellanic Clouds are added as two patches. The map is a 256 x 48 grid in galactic coordinates (longitude
180..-180 degrees, latitude -45..+45 degrees), stored as 5-bit brightness in gamma 2.2, six texels per 32-bit word.

It writes the `OC_MILKY` block of `oc_sky.frag`:

- `OC_MILKY_W`, `OC_MILKY_H`: grid size
- `OC_MILKY_B`: latitude range in degrees
- `OC_MILKY_0`, `OC_MILKY_1`: the packed map, in chunks of 1024 words
- `ocMilkyWord()`: chunk lookup

`milkyWay()` in `oc_sky.frag` adds the fine structure (star clouds, dust lanes) at a quarter of the screen's resolution;
`oc_grade.frag` adds the colour (one faint, slightly warm grey) and the grain of faint stars.

Requires Python 3 with numpy, plus Pillow for `--preview`.

```sh
# compute only, print statistics
python3 tools/milky_way.py Contents/mods/DeadCountyNights/common/shaderpacks/DeadCountyNights/shaders/oc_sky.frag
# save a comparison image: the map now in the shader (top) and the newly computed one (bottom)
python3 tools/milky_way.py <path to oc_sky.frag> --preview milky.png
# replace the OC_MILKY block in the shader
python3 tools/milky_way.py <path to oc_sky.frag> --write
```

The noise uses a fixed seed, so the output is reproducible. A run takes about half a minute.

## `bright_stars.py`: brightest stars

Takes the N brightest stars (512 by default) from the **Yale Bright Star Catalogue, 5th Revised Ed.** (Hoffleit &
Warren 1991). The catalogue is in the **public domain** and is not included here. Download `bsc5.dat` from
<http://tdc-www.harvard.edu/catalogs/bsc5.html>. The script uses each star's J2000 position, V magnitude and B-V
colour. Viewpoint draws stars before its temporal anti-aliasing, which dims one-pixel points when the camera moves. The
pack draws these brightest stars after it, so they stay steady.

It produces the `OC_STARS` block of `oc_grade.frag`:

- `OC_STAR_BANDS`, `OC_STAR_RAS`: sky cells, 16 declination bands x 32 right ascension cells
- `OC_STAR`: two words per star, `RA16 | Dec16 << 16` and `(V*100+200) | (B-V*100+50) << 11`
- `OC_STAR_CELL`: start index of each cell, two 16-bit values per word

They are read by `brightStars()` in `oc_grade.frag`.

Requires Python 3 only.

```sh
python3 tools/bright_stars.py bsc5.dat stars.glsl [N]
```

Then replace the lines between `// >>> OC_STARS ...` and `// <<< OC_STARS` in `oc_grade.frag` with the contents
of `stars.glsl`. Keep both marker lines.

## License

Copyright (C) 2026 Okarim

Licensed under GPL-3.0-or-later, like the rest of this repository. The data they produce is derived from a
public-domain catalogue (stars) and from our own model (Milky Way).

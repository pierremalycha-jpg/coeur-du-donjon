#!/usr/bin/env python3
"""Tire un PNG propre d'un aperçu PixelLab (pixelart_workbench / get_*).

L'aperçu porte un bandeau de titre en haut, peut être agrandi, et remplace
la transparence par un fond uni. On retire le bandeau, on revient à la
taille réelle (plus proche voisin) et, sauf --opaque, le fond devient
transparent.

  pl_extract.py <aperçu.png> <sortie.png> <largeur> <hauteur> [--opaque]
"""
import sys
from collections import Counter
from PIL import Image

src, out, w, h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
opaque = "--opaque" in sys.argv
im = Image.open(src).convert("RGBA")
k = im.width // w
assert im.width == w * k, f"largeur {im.width} n'est pas un multiple de {w}"
body = im.crop((0, im.height - h * k, im.width, im.height))
if k > 1:
    body = body.resize((w, h), Image.NEAREST)
if not opaque:
    edge = [body.getpixel((x, y)) for x in range(w) for y in (0, h - 1)] + [body.getpixel((x, y)) for y in range(h) for x in (0, w - 1)]
    bg = Counter(edge).most_common(1)[0][0]
    px = body.load()
    for y in range(h):
        for x in range(w):
            if px[x, y] == bg:
                px[x, y] = (0, 0, 0, 0)
body.save(out)
print(out, body.size, "x%d" % k)

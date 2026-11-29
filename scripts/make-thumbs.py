# Vorschaubilder für die kleinen Übungs-Quadrate: Motiv erkennen, mittig mit gleichem Rand einpassen.
# Aufruf: python3 scripts/make-thumbs.py  (schreibt src/assets/exercises/thumb/*.webp)
import glob, os
from PIL import Image, ImageChops, ImageFilter

SRC = 'src/assets/exercises'
OUT = os.path.join(SRC, 'thumb')
SIZE = 192          # 2–3× der größten Icon-Größe
MARGIN = 0.07       # Rand je Seite
BG = (0x26, 0x26, 0x28)

os.makedirs(OUT, exist_ok=True)
for f in sorted(glob.glob(os.path.join(SRC, '*.webp'))):
    im = Image.open(f).convert('RGB')
    # Hintergrund aus den Ecken schätzen, Abweichung = Motiv
    w, h = im.size
    corners = [im.getpixel((x, y)) for x, y in [(2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3)]]
    bg = tuple(sum(c[i] for c in corners) // 4 for i in range(3))
    diff = ImageChops.difference(im, Image.new('RGB', im.size, bg)).convert('L').filter(ImageFilter.MedianFilter(5))
    mask = diff.point(lambda v: 255 if v > 22 else 0)
    box = mask.getbbox() or (0, 0, w, h)
    x0, y0, x1, y1 = box
    side = max(x1 - x0, y1 - y0)
    side = int(side / (1 - 2 * MARGIN))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    canvas = Image.new('RGB', (side, side), bg)
    canvas.paste(im, (int(side / 2 - cx), int(side / 2 - cy)))
    canvas = canvas.resize((SIZE, SIZE), Image.LANCZOS)
    canvas.save(os.path.join(OUT, os.path.basename(f)), 'WEBP', quality=86)
    print(os.path.basename(f), box)

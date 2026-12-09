# Dunkles Design dunkler: eingebrannten Bild-/Video-Hintergrund (~37 Grau) auf das neue --img-bg (15) absenken.
# Tonkurve je Kanal: v ≤ 37 → v·15/37, darüber linear bis 255 (Figur bleibt hell, Schatten werden etwas tiefer).
# EINMALIG anwenden (erneutes Ausführen würde weiter abdunkeln). Angewendet am 09.12.2026.
# Aufruf: python3 scripts/darken-dark-assets.py
import glob, subprocess, sys
from PIL import Image
SRC, DST = 37.0, 15.0
lut = [round(v * DST / SRC) if v <= SRC else round(DST + (v - SRC) * (255 - DST) / (255 - SRC)) for v in range(256)]
imgs = sorted(glob.glob('src/assets/exercises/*.webp') + glob.glob('src/assets/exercises/thumb/*.webp') + ['src/assets/body/body.webp'])
for f in imgs:
    im = Image.open(f)
    mode = im.mode
    rgb = im.convert('RGBA') if 'A' in mode else im.convert('RGB')
    bands = list(rgb.split())
    for i in range(3):
        bands[i] = bands[i].point(lut)
    out = Image.merge(rgb.mode, bands)
    out.save(f, 'WEBP', quality=88, method=6)
print(len(imgs), 'Bilder')
expr = f"if(lte(val,{SRC}),val*{DST}/{SRC},{DST}+(val-{SRC})*{255-DST}/{255-SRC})"
vids = sorted(glob.glob('public/videos/*.mp4'))
for f in vids:
    tmp = f + '.tmp.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f, '-vf', f"lutrgb=r='{expr}':g='{expr}':b='{expr}'", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '28', '-preset', 'slow', '-movflags', '+faststart', '-an', tmp], check=True)
    subprocess.run(['mv', tmp, f], check=True)
print(len(vids), 'Videos')

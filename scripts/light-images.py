# Helle Varianten der Übungsbilder: dunklen Render-Hintergrund per GrabCut freistellen und auf #ECECF0 setzen.
# Aufruf: python3 scripts/light-images.py src/assets/exercises src/assets/exercises/light   (Boden-Motive: FLOOR_T=24)
import sys, os, glob
import numpy as np, cv2
from PIL import Image
from scipy import ndimage
LIGHT = np.array([0xEC, 0xEC, 0xF0], float)
FLOOR_T = float(os.environ.get('FLOOR_T', '14'))
def key(path, out, light=LIGHT, dbg=False):
    rgb = np.asarray(Image.open(path).convert('RGB'))
    im = rgb.astype(float)
    h, w, _ = im.shape
    corners = np.array([im[2,2], im[2,w-3], im[h-3,2], im[h-3,w-3]])
    bg = np.median(corners, axis=0); bgL = bg.mean()
    dist = np.sqrt(((im - bg) ** 2).sum(-1))
    g = im.mean(-1)
    mean = ndimage.uniform_filter(g, 5); sq = ndimage.uniform_filter(g * g, 5)
    lstd = np.sqrt(np.maximum(sq - mean * mean, 0))
    flat = (dist < 6) & (lstd < 1.2)
    lab, n = ndimage.label(flat)
    sizes = ndimage.sum(flat, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool); keep[1:] = sizes > 0.002 * h * w
    surebg = keep[lab]
    surefg = ndimage.binary_erosion((dist > 45) | (lstd > 8), iterations=2)
    mask = np.full((h, w), cv2.GC_PR_FGD, np.uint8)
    mask[ndimage.binary_dilation(surebg, iterations=0) if False else surebg] = cv2.GC_BGD
    # dunkler Rand um die Figur (Umgebungsschatten): eher Hintergrund
    near = ndimage.binary_dilation(surebg, iterations=8) & ~surebg & (g < bgL + 10) & (lstd < 4)
    mask[near] = cv2.GC_PR_BGD
    # Boden/Schattenflächen: glatt und nah am Hintergrundton → eher Hintergrund
    floorish = (np.abs(g - bgL) < FLOOR_T) & (lstd < 2.5)
    mask[floorish & (mask == cv2.GC_PR_FGD)] = cv2.GC_PR_BGD
    mask[surefg] = cv2.GC_FGD
    bgdModel = np.zeros((1, 65), np.float64); fgdModel = np.zeros((1, 65), np.float64)
    cv2.grabCut(rgb[..., ::-1].copy(), mask, None, bgdModel, fgdModel, 4, cv2.GC_INIT_WITH_MASK)
    fgm = ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)
    # kleine Inseln weg
    nl, ll, st, _ = cv2.connectedComponentsWithStats(fgm, 8)
    for i in range(1, nl):
        if st[i, cv2.CC_STAT_AREA] < 0.0008 * h * w: fgm[ll == i] = 0
    nl, ll, st, _ = cv2.connectedComponentsWithStats(1 - fgm, 8)
    for i in range(1, nl):
        if st[i, cv2.CC_STAT_AREA] < 0.0003 * h * w: fgm[ll == i] = 1
    a = cv2.GaussianBlur(fgm.astype(np.float32), (0, 0), 0.9)
    a = np.clip((a - 0.3) / 0.6, 0, 1)
    res = im * a[..., None] + light * (1 - a[..., None])
    Image.fromarray(res.astype(np.uint8)).save(out, 'WEBP', quality=88)
if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    os.makedirs(dst, exist_ok=True)
    for f in sys.argv[3:] or sorted(glob.glob(os.path.join(src, '*.webp'))):
        f = f if os.path.isabs(f) else os.path.join(src, f)
        key(f, os.path.join(dst, os.path.basename(f)))

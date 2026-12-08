# Helle Varianten der Bewegungsvideos (Bild für Bild wie light-images.py, mit leichter zeitlicher Glättung).
# Aufruf: python3 scripts/light-videos.py public/videos/x.mp4 public/videos/light/x.mp4
import sys, os, subprocess
import numpy as np, cv2
from scipy import ndimage
LIGHT = np.array([0xEC, 0xEC, 0xF0], np.float32)
FLOOR_T = float(os.environ.get('FLOOR_T', '14'))
def frame_mask(rgb, bg, prev=None):
    im = rgb.astype(np.float32); h, w, _ = im.shape
    bgL = bg.mean()
    dist = np.sqrt(((im - bg) ** 2).sum(-1)); g = im.mean(-1)
    mean = cv2.blur(g, (5, 5)); sq = cv2.blur(g * g, (5, 5)); lstd = np.sqrt(np.maximum(sq - mean * mean, 0))
    flat = ((dist < 8) & (lstd < 1.6)).astype(np.uint8)
    nl, ll, st, _ = cv2.connectedComponentsWithStats(flat, 4)
    big = np.zeros(nl, bool); big[1:] = st[1:, cv2.CC_STAT_AREA] > 0.002 * h * w
    surebg = big[ll]
    surefg = ndimage.binary_erosion((dist > 45) | (lstd > 8), iterations=2)
    mask = np.full((h, w), cv2.GC_PR_FGD, np.uint8)
    mask[surebg] = cv2.GC_BGD
    near = ndimage.binary_dilation(surebg, iterations=8) & ~surebg & (g < bgL + 10) & (lstd < 4)
    mask[near] = cv2.GC_PR_BGD
    floorish = (np.abs(g - bgL) < FLOOR_T) & (lstd < 2.5)
    mask[floorish & (mask == cv2.GC_PR_FGD)] = cv2.GC_PR_BGD
    if prev is not None:
        # zeitliche Stabilität: was im letzten Bild sicher Hintergrund war und hier flach/dunkel ist, eher Hintergrund
        mask[(prev < 0.05) & (mask == cv2.GC_PR_FGD) & (dist < 20)] = cv2.GC_PR_BGD
    mask[surefg] = cv2.GC_FGD
    bgdModel = np.zeros((1, 65), np.float64); fgdModel = np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(np.ascontiguousarray(rgb[..., ::-1]), mask, None, bgdModel, fgdModel, 3, cv2.GC_INIT_WITH_MASK)
    except cv2.error:
        pass
    fgm = ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)
    nl, ll, st, _ = cv2.connectedComponentsWithStats(fgm, 8)
    small = np.zeros(nl, bool); small[1:] = st[1:, cv2.CC_STAT_AREA] < 0.0008 * h * w
    fgm[small[ll]] = 0
    nl, ll, st, _ = cv2.connectedComponentsWithStats(1 - fgm, 8)
    small = np.zeros(nl, bool); small[1:] = st[1:, cv2.CC_STAT_AREA] < 0.0003 * h * w
    fgm[small[ll]] = 1
    a = cv2.GaussianBlur(fgm.astype(np.float32), (0, 0), 0.9)
    return np.clip((a - 0.3) / 0.6, 0, 1)
def run(src, dst):
    p = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip().split(',')
    w, h, fps = int(p[0]), int(p[1]), p[2]
    dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', src, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    enc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', fps, '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '28', '-preset', 'slow', '-movflags', '+faststart', '-an', dst], stdin=subprocess.PIPE)
    bg = None; prev = None; n = 0
    while True:
        buf = dec.stdout.read(w * h * 3)
        if len(buf) < w * h * 3: break
        rgb = np.frombuffer(buf, np.uint8).reshape(h, w, 3)
        if bg is None:
            im = rgb.astype(np.float32)
            bg = np.median(np.array([im[2, 2], im[2, w - 3], im[h - 3, 2], im[h - 3, w - 3]]), axis=0)
        a = frame_mask(rgb, bg, prev)
        if prev is not None: a = 0.65 * a + 0.35 * prev   # leichtes Glätten gegen Flackern
        prev = a
        out = rgb.astype(np.float32) * a[..., None] + LIGHT * (1 - a[..., None])
        enc.stdin.write(out.astype(np.uint8).tobytes()); n += 1
    enc.stdin.close(); enc.wait(); dec.wait()
    return n
if __name__ == '__main__':
    import time; t = time.time()
    n = run(sys.argv[1], sys.argv[2])
    print(os.path.basename(sys.argv[1]), n, 'frames', round(time.time() - t, 1), 's', os.path.getsize(sys.argv[2]) // 1024, 'KB', flush=True)

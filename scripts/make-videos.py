# Bewegungsvideos aufbereiten: Rohvideo (5 s) -> vor- und rückwärts als nahtlose 10-s-Schleife,
# 540 px, ohne Ton, faststart. Schreibt public/videos/<id>.mp4 und src/data/exerciseVideoIds.ts.
# Aufruf: python3 scripts/make-videos.py <ordner-mit-rohvideos> [id ...]
import os, subprocess, sys

src = sys.argv[1]
only = set(sys.argv[2:])
out = 'public/videos'
os.makedirs(out, exist_ok=True)
for f in sorted(os.listdir(src)):
    if not f.endswith('.mp4'):
        continue
    vid = f[:-4]
    if only and vid not in only:
        continue
    subprocess.run([
        'ffmpeg', '-v', 'error', '-y', '-i', os.path.join(src, f),
        '-filter_complex', '[0:v]scale=540:540:flags=lanczos,split[a][b];[b]reverse,trim=start_frame=1,setpts=PTS-STARTPTS[r];[a][r]concat=n=2:v=1:a=0[v]',
        '-map', '[v]', '-an', '-c:v', 'libx264', '-profile:v', 'main', '-crf', '28', '-preset', 'slow',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', os.path.join(out, vid + '.mp4'),
    ], check=True)
ids = sorted(f[:-4] for f in os.listdir(out) if f.endswith('.mp4'))
with open('src/data/exerciseVideoIds.ts', 'w') as fh:
    fh.write('// automatisch erzeugt von scripts/make-videos.py\n')
    fh.write('export const VIDEO_IDS = new Set<string>([\n' + ''.join(f"  '{i}',\n" for i in ids) + ']);\n')
print(len(ids), 'Videos')

#!/usr/bin/env python3
"""Makes the small test clip used by the Media Studio video test.

The clip sweeps from pure blue (first frame) to pure red (last frame) while a white marker travels
from left to right, so the first and the last frame cannot be confused. Outputs, next to this script:
out.mp4, first.png, last.png and seek.png (the frame the app seeks to: duration - 0.08 s).
"""
import shutil
import subprocess
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
FRAMES, FPS, W, H = 48, 24, 640, 360
tmp = HERE / "frames"
shutil.rmtree(tmp, ignore_errors=True)
tmp.mkdir()

for i in range(FRAMES):
    t = i / (FRAMES - 1)
    img = np.zeros((H, W, 3), np.uint8)
    img[:] = (int(255 * (1 - t)), 20, int(255 * t))  # BGR: blue → red
    x = int(20 + (W - 80) * t)
    cv2.rectangle(img, (x, H // 2 - 20), (x + 40, H // 2 + 20), (255, 255, 255), -1)
    cv2.putText(img, f"frame {i + 1}", (16, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (255, 255, 255), 2)
    cv2.imwrite(str(tmp / f"{i:03d}.png"), img)

subprocess.run(
    ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(tmp / "%03d.png"),
     "-c:v", "libx264", "-profile:v", "baseline", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(HERE / "out.mp4")],
    check=True,
)
seek = round((FRAMES / FPS - 0.08) * FPS)
for name, idx in (("first", 0), ("last", FRAMES - 1), ("seek", seek)):
    shutil.copyfile(tmp / f"{idx:03d}.png", HERE / f"{name}.png")
shutil.rmtree(tmp)

probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration,size:stream=codec_name,width,height", "-of", "default=nw=1", str(HERE / "out.mp4")],
                       capture_output=True, text=True, check=True).stdout
print(probe.strip().replace("\n", " · "))
print(f"seek frame index {seek} of {FRAMES}")

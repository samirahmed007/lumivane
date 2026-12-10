#!/usr/bin/env bash
# Usage: shot.sh <name> [url] [theme] [width] [height]
# Opens the URL (optional), applies the theme, saves a downscaled JPEG to scripts/shots/<name>.jpg
set -e
name="$1"; url="$2"; theme="$3"; w="${4:-1440}"; h="${5:-900}"
out="/home/z/my-project/scripts/shots/$name"
agent-browser set viewport "$w" "$h" >/dev/null 2>&1
if [ -n "$url" ]; then agent-browser open "$url" >/dev/null 2>&1; agent-browser wait --load networkidle >/dev/null 2>&1 || true; fi
if [ -n "$theme" ]; then
  agent-browser eval "localStorage.setItem('lumivane-theme','$theme');try{localStorage.setItem('lmv:theme','$theme')}catch(e){}" >/dev/null 2>&1
  agent-browser reload >/dev/null 2>&1
  agent-browser wait --load networkidle >/dev/null 2>&1 || true
fi
sleep 1
agent-browser screenshot "$out.png" >/dev/null 2>&1
python3 - "$out" <<'EOF'
import sys
from PIL import Image
p = sys.argv[1]
im = Image.open(p + ".png").convert("RGB")
w, h = im.size
s = 1280 / w
im = im.resize((1280, int(h * s)), Image.LANCZOS)
im.save(p + ".jpg", quality=72, optimize=True)
print(p + ".jpg", im.size)
EOF

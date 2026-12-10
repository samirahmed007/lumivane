#!/usr/bin/env python3
"""Checks the Media Studio test run, then exercises the two video API styles the browser test did not use.

Usage: verify_studio.py <app base url> <temporary provider id> '<ids json from the browser test>'
  1. store records and saved files of the image, the video and its extension
  2. what the temporary video API received (prompt, start frame) and whether the captured start frame
     really is the last frame of the clip
  3. the fal queue style and the OpenAI /videos style, submitted through the app's API
"""
import base64
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
BASE, PROVIDER = sys.argv[1], sys.argv[2]
IDS = json.loads(sys.argv[3])
IDS = IDS.get("ids", IDS)  # the caller passes the result line of the browser test
MOCK = "http://127.0.0.1:13099"
failures = []


def check(label, ok, detail=""):
    print(f"  [{'PASS' if ok else 'FAIL'}] {label}" + (f" — {detail}" if detail else ""))
    if not ok:
        failures.append(label)


def call(path, method="GET", body=None):
    req = urllib.request.Request(BASE + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]


def media_bytes(item_id):
    with urllib.request.urlopen(f"{BASE}/api/media/file/{item_id}", timeout=30) as r:
        return r.headers.get("content-type"), r.read()


def mock(path):
    with urllib.request.urlopen(MOCK + path, timeout=10) as r:
        return json.loads(r.read())


def read_frame(name):
    """A PNG written by make_test_video.py, or a .txt holding the captured frame as a data URL."""
    data = (HERE / name).read_bytes()
    if name.endswith(".txt"):
        data = base64.b64decode(data.decode().split(",", 1)[1])
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


print("Store records")
status, items = call("/api/media")
check("media list answers", status == 200 and isinstance(items, list), f"HTTP {status}")
items = items if isinstance(items, list) else []
by_id = {i["id"]: i for i in items}

image_id = IDS["image"].rsplit("/", 1)[-1]
img = by_id.get(image_id)
check("image saved and finished", img and img["status"] == "done" and img["kind"] == "image", json.dumps({k: img.get(k) for k in ("status", "kind", "providerName", "modelId")} if img else None))
if img:
    ctype, data = media_bytes(image_id)
    check("image file is served", (ctype or "").startswith("image/") and len(data) > 5000, f"{ctype}, {len(data)} bytes")

vid = by_id.get(IDS["video"])
check("video saved and finished", vid and vid["status"] == "done" and vid["kind"] == "video", json.dumps({k: vid.get(k) for k in ("status", "kind", "providerName", "modelId", "file")} if vid else None))
check("original clip has no parent and no start frame", vid and not vid.get("extendedFrom") and not vid["params"].get("hasImage"))
if vid:
    ctype, data = media_bytes(IDS["video"])
    check("video file is served as mp4, byte-identical to the mock's clip", ctype == "video/mp4" and data == (HERE / "out.mp4").read_bytes(), f"{ctype}, {len(data)} bytes")

ext = by_id.get(IDS["extension"])
check("extension is linked to its parent clip", ext and ext.get("extendedFrom") == IDS["video"], json.dumps({"extendedFrom": ext.get("extendedFrom")} if ext else None))
check("extension was sent with a start frame and finished", ext and ext["params"].get("hasImage") is True and ext["status"] == "done", json.dumps({k: ext.get(k) for k in ("status", "file")} if ext else None))

print("Requests received by the temporary video API")
rows = [json.loads(line) for line in (HERE / "requests.jsonl").read_text().splitlines() if line.strip()]
check("two video jobs were submitted", len(rows) == 2, f"{len(rows)} request(s)")
first, second = (rows + [None, None])[:2]
check("first job: text to video, no start frame", first and not first["hasImage"] and "neon-lit alley" in (first.get("prompt") or "") and first.get("seconds") == 5, json.dumps(first))
check("extension job: start frame attached, continuation prompt", second and second["hasImage"] and (second.get("imageMeta") or "").startswith("data:image/jpeg") and (second.get("prompt") or "").startswith("Continue the scene seamlessly:"), json.dumps(second))

print("Captured start frame")
captured_path = next((p for p in HERE.glob("frame-*.txt")), None)
if captured_path:
    captured = read_frame(captured_path.name)
    seek, first_frame = read_frame("seek.png"), read_frame("first.png")
    check("captured frame has the clip's dimensions", captured.shape == seek.shape, f"{captured.shape[1]}×{captured.shape[0]} vs {seek.shape[1]}×{seek.shape[0]}")
    diff_seek = float(np.mean(np.abs(captured.astype(int) - seek.astype(int))))
    diff_first = float(np.mean(np.abs(captured.astype(int) - first_frame.astype(int))))
    check("captured frame matches the clip's last frame (mean difference < 10)", diff_seek < 10, f"{diff_seek:.2f}")
    check("captured frame is not the first frame (mean difference > 100)", diff_first > 100, f"{diff_first:.2f}")
    mean_bgr = captured.reshape(-1, 3).mean(axis=0)
    check("captured frame is red like the end of the clip (R > 200, B < 80)", mean_bgr[2] > 200 and mean_bgr[0] < 80, f"BGR means {np.round(mean_bgr, 1).tolist()}")
else:
    check("start frame image was received", False, "no frame-*.txt")

print("Other video API styles through the app's API")
STYLES = {
    "generic JSON, link in the status": {"videoKind": "generic", "endpoints": {"video": "/videos-with-url", "videoStatus": "/videos/{id}"}, "image": True},
    "generic JSON, no link (clip next to the status)": {"videoKind": "generic", "endpoints": {"video": "/videos", "videoStatus": "/videos/{id}"}, "image": False},
    "fal queue": {"videoKind": "fal", "endpoints": {"video": MOCK + "/fal/{model}"}, "image": False},
    "OpenAI /videos": {"videoKind": "openai", "endpoints": {"video": "/videos", "videoStatus": "/videos/{id}"}, "image": True},
}
style_items = []
for label, patch in STYLES.items():
    st, _ = call(f"/api/providers/{PROVIDER}", "PUT", patch)
    mock("/__reset")
    body = {"providerId": PROVIDER, "modelId": "mock-video", "prompt": f"style test: {label}", "seconds": 4, "aspect": "16:9", "resolution": "720p"}
    if patch["image"]:
        body["image"] = "data:image/png;base64," + base64.b64encode((HERE / "first.png").read_bytes()).decode()
    st, item = call("/api/media/video", "POST", body)
    if st != 200:
        check(f"{label}: job accepted", False, f"HTTP {st} {item}")
        continue
    style_items.append(item["id"])
    it = None
    for _ in range(60):
        _, current = call("/api/media")
        it = next(i for i in current if i["id"] == item["id"])
        if it["status"] in ("done", "error"):
            break
        time.sleep(1)
    check(f"{label}: job finished with a saved clip", it and it["status"] == "done" and it.get("file", "").endswith(".mp4"), (it or {}).get("error") or it["status"])
    row = json.loads((HERE / "requests.jsonl").read_text().splitlines()[0])
    check(f"{label}: request carried prompt, duration and size", (row.get("prompt") or "").startswith("style test:") and {str(row.get("seconds")), str(row.get("duration"))} & {"4"} and bool(row.get("size") or row.get("aspect_ratio")), json.dumps(row))
    check(f"{label}: start frame {'sent as a file part' if patch['image'] else 'not required'}", row["hasImage"] == patch["image"], f"content-type {row.get('contentType')}")

print()
print("STUDIO DATA TEST: " + ("PASSED" if not failures else f"FAILED ({len(failures)}): " + "; ".join(failures)))
print(json.dumps({"cleanup": style_items + [i["id"] for i in items if i.get("providerId") == PROVIDER] + [image_id]}))
sys.exit(1 if failures else 0)

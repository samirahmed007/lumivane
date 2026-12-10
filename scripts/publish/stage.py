#!/usr/bin/env python3
"""Assemble the ZCode Sites upload package for Lumivane (.zcode-site/stage) from the standalone build.

Only what the site needs at runtime is copied: the standalone server, the dependencies Next.js traced for it,
the compiled app and the public assets. The build output also sweeps in local files that must never be
uploaded (.env, local data and chats, logs, tooling), so this works from an allow-list and then verifies that
no value from .env appears anywhere in the package.

The published site is public: no access code is set (no LUMIVANE_ACCESS_CODE in start.sh), so the gate
in src/proxy.ts never activates. The code file for the private variant stays in .zcode-site/access-code
if it exists, for the complete-package zip.

Usage: python3 scripts/publish/stage.py      (run scripts/publish/build.sh first)
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / ".next-prod"
STANDALONE = BUILD / "standalone"
STAGE = ROOT / ".zcode-site" / "stage"

START_SH = """#!/usr/bin/env bash
# ZCode Sites start script for Lumivane (Next.js standalone server). Runs in the foreground on 0.0.0.0:3000.
# Dependencies are already in ./node_modules (traced by the Next.js standalone build for linux x64).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

export NODE_ENV=production
export PORT="${PORT:-3000}"
# Different frameworks read different variables for the bind address; set all of them.
export HOST=0.0.0.0 HOSTNAME=0.0.0.0
# The instance has 1 GB; leave headroom for non-heap memory.
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=768}"
# Writable but temporary storage (lost when the instance is recycled).
export DATA_DIR="${DATA_DIR:-$PWD/data}"
mkdir -p "$DATA_DIR"

# Everything the app keeps (providers, API keys, skills, chats, generated media, the agent workspace) lives
# in the temporary data folder and is cleared when the instance restarts.
export LUMIVANE_DATA="$DATA_DIR/lumivane"
export WORKSPACE_DIR="$DATA_DIR/workspace"
mkdir -p "$LUMIVANE_DATA" "$WORKSPACE_DIR"

# No LUMIVANE_ACCESS_CODE here: the published site is fully public, no sign-in. The gate in src/proxy.ts
# stays available for self-hosted copies that want privacy (export the variable in start.sh there).

exec node server.js
"""

EXPECTED_TOP = {"start.sh", "server.js", "package.json", "node_modules", ".next-prod", "public"}


def copy_stage() -> None:
    if not (STANDALONE / "server.js").exists():
        sys.exit("No standalone build found. Run scripts/publish/build.sh first.")
    if STAGE.exists():
        shutil.rmtree(STAGE)
    STAGE.mkdir(parents=True)
    shutil.copy2(STANDALONE / "server.js", STAGE / "server.js")
    shutil.copy2(STANDALONE / "package.json", STAGE / "package.json")
    shutil.copytree(STANDALONE / "node_modules", STAGE / "node_modules")
    shutil.copytree(STANDALONE / ".next-prod", STAGE / ".next-prod")
    # The standalone server reads the static chunks and the public files from next to its compiled app.
    shutil.copytree(BUILD / "static", STAGE / ".next-prod" / "static")
    shutil.copytree(ROOT / "public", STAGE / "public")


def env_values() -> list[tuple[str, bytes]]:
    values = []
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            m = re.match(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$", line)
            if not m:
                continue
            value = m.group(2).strip().strip('"').strip("'")
            if value:
                values.append((m.group(1), value.encode()))
    return values


def files():
    for path in sorted(STAGE.rglob("*")):
        if path.is_symlink():
            yield path, path.readlink().as_posix().encode()
        elif path.is_file():
            yield path, path.read_bytes()


def verify() -> None:
    top = {p.name for p in STAGE.iterdir()}
    unexpected = top - EXPECTED_TOP
    if unexpected:
        sys.exit(f"Unexpected entries in the stage: {sorted(unexpected)}")

    total = 0
    count = 0
    biggest = (0, "")
    glibc = (0, 0, "")
    hits = []
    forbidden = []
    values = env_values()
    for path, data in files():
        count += 1
        total += len(data)
        if len(data) > biggest[0]:
            biggest = (len(data), str(path.relative_to(STAGE)))
        if path.name.startswith(".env") or path.suffix in {".pem", ".key"}:
            forbidden.append(str(path.relative_to(STAGE)))
        for name, value in values:
            if value in data:
                hits.append((name, str(path.relative_to(STAGE))))
        # Prebuilt native libraries name the glibc versions they need; the cloud image has glibc 2.36.
        for major, minor in re.findall(rb"GLIBC_(\d+)\.(\d+)", data):
            version = (int(major), int(minor))
            if version > glibc[:2]:
                glibc = (*version, str(path.relative_to(STAGE)))

    if forbidden:
        sys.exit(f"Secret-like files in the stage: {forbidden}")
    if hits:
        sys.exit(f"A value from .env was found in the stage (not shown): {hits}")

    print(f"stage: {count} files, {total / 1e6:.1f} MB, largest {biggest[0] / 1e6:.1f} MB ({biggest[1]})")
    print(f"native code needs at most glibc {glibc[0]}.{glibc[1]} ({glibc[2] or 'no glibc-linked files'})")
    print(f"secret scan: {len(values)} value(s) from .env searched, none found; no .env files in the stage")


def main() -> None:
    copy_stage()
    start = STAGE / "start.sh"
    start.write_text(START_SH)
    start.chmod(0o755)
    verify()
    print("the stage starts the site fully public: no access code is set")


if __name__ == "__main__":
    main()

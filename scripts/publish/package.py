#!/usr/bin/env python3
"""Rebuild download/Lumivane-2.4.0-complete-package.zip so it matches the current source.

The archive holds the runnable app (the deploy stage) plus the complete source, desktop client, skills
and scripts — the same layout as the last release. Requires scripts/publish/build.sh and
scripts/publish/stage.py to have been run so .zcode-site/stage is fresh.

Usage: python3 scripts/publish/package.py
"""
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STAGE = ROOT / ".zcode-site" / "stage"
OUT = ROOT / "download" / "Lumivane-2.4.0-complete-package.zip"

# Everything that is part of the project, minus what is never shipped.
INCLUDE = ["src", "public", "desktop", "skills", "scripts", "db", "package.json", "package-lock.json",
           "tsconfig.json", "next.config.ts", "next-env.d.ts", "eslint.config.mjs", "drizzle.config.json"]
EXCLUDE_DIRS = {"node_modules", ".next", ".next-prod", ".zcode-site", "download", "upload", "tmp-data"}


def add(zf: zipfile.ZipFile, path: Path, rel: str) -> None:
    """Add a file with a safe 1980 timestamp (recycled sandboxes can carry pre-1980 mtimes)."""
    info = zipfile.ZipInfo(rel, date_time=(1980, 1, 1, 0, 0, 0))
    info.external_attr = 0o755 << 16 if path.stat().st_mode & 0o111 else 0o644 << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    with path.open("rb") as fh:
        zf.writestr(info, fh.read())


def stage_ready() -> bool:
    return (STAGE / "start.sh").exists() and (STAGE / "server.js").exists()


def add_source(zf: zipfile.ZipFile) -> int:
    count = 0
    for name in INCLUDE:
        path = ROOT / name
        if not path.exists():
            continue
        if path.is_file():
            add(zf, path, name)
            count += 1
            continue
        for f in sorted(path.rglob("*")):
            if f.is_dir() or any(part in EXCLUDE_DIRS for part in f.parts):
                continue
            rel = f.relative_to(ROOT).as_posix()
            add(zf, f, rel)
            count += 1
    return count


def main() -> None:
    if not stage_ready():
        sys.exit("The stage is missing or incomplete. Run scripts/publish/build.sh and stage.py first.")
    if OUT.exists():
        OUT.unlink()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        # The runnable app: exactly the deploy stage, under .zcode-site/stage/.
        for f in sorted((STAGE).rglob("*")):
            if f.is_dir() or f.is_symlink():
                continue
            rel = f.relative_to(ROOT).as_posix()
            add(zf, f, rel)
        n_stage = len(zf.namelist())
        n_src = add_source(zf)
    with zipfile.ZipFile(OUT) as zf:
        names = zf.namelist()
        bad = zf.testzip()
        total = sum(i.file_size for i in zf.infolist())
    if bad:
        sys.exit(f"The rebuilt zip is corrupt at {bad}")
    print(f"rebuilt {OUT.name}: {len(names)} files, {total / 1e6:.1f} MB unpacked")
    print(f"  stage files: {n_stage}, source files: {n_src}")
    print(f"  archive size: {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()

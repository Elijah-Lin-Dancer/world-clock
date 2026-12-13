#!/usr/bin/env python3
"""Derive the 900×506 desktop-1x city-hero variant from the 1200×675 files.

The 1200 files are the source of truth for the city hero; this script keeps a
smaller middle step for phones so they do not have to download the desktop
image. Run it after `refetch-city-photos-1200.py` or `optimize-city-photos.py`.
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
SITE = HERE.parent
SRC_DIR = SITE / "public/city-photos-1200"
OUT_DIR = SITE / "public/city-photos-900"
MID_W, MID_H = 900, 506
QUALITY = 82


def main() -> int:
    files = sorted(SRC_DIR.glob("*.webp"))
    if not files:
        raise SystemExit(f"no 1200px WebP files under {SRC_DIR}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    total = 0
    for index, source in enumerate(files, 1):
        with Image.open(source) as image:
            image = image.convert("RGB").resize((MID_W, MID_H), Image.LANCZOS)
            destination = OUT_DIR / source.name
            image.save(destination, "WEBP", quality=QUALITY, method=6)
        total += destination.stat().st_size
        if index % 100 == 0 or index == len(files):
            print(
                f"  … {index}/{len(files)}，{total / 1024 / 1024:.1f}MB",
                flush=True,
            )
    print(f"完成 {len(files)} 张 {MID_W}×{MID_H} WebP，合计 {total / 1024 / 1024:.1f}MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())

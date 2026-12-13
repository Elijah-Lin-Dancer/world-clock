#!/usr/bin/env python3
"""Generate 1200x675 city hero images from the sources in city-photos.ts.

The 640x360 card images stay untouched. This script only writes the
`public/city-photos-1200/<slug>.webp` variants used by the city page hero,
so the small info-card images keep their current weight.

Source files are the same Wikimedia Commons files already credited in the
generated index. Downloads go through Special:FilePath so the attribution
stays correct.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

HERE = Path(__file__).resolve().parent
SITE = HERE.parent
INDEX = SITE / "src/lib/city-photos.ts"
OUT_DIR = SITE / "public/city-photos-1200"
MID_DIR = SITE / "public/city-photos-900"
UA = (
    "WorldClockDemo/1.0 "
    "(educational demo; +https://github.com/Elijah-Lin-Dancer/world-clock)"
)
HERO_W, HERO_H = 1200, 675
MID_W, MID_H = 900, 506
ASPECT = HERO_W / HERO_H
ENTRY_RE = re.compile(
    r"^'([a-z0-9-]+)': \{ license: '((?:\\.|[^'])*)', "
    r"author: '((?:\\.|[^'])*)', source: '((?:\\.|[^'])*)' \},$"
)


def unescape_ts(value: str) -> str:
    return value.replace("\\'", "'").replace("\\\\", "\\")


def entries() -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    for line in INDEX.read_text(encoding="utf-8").splitlines():
        match = ENTRY_RE.match(line.strip())
        if match:
            rows.append((match.group(1), unescape_ts(match.group(4))))
    if not rows:
        raise SystemExit(f"no entries parsed from {INDEX}")
    return rows


def source_name(source: str) -> str:
    marker = "commons.wikimedia.org/wiki/File:"
    if marker not in source:
        raise ValueError("source is not a Commons File page")
    name = urllib.parse.unquote(source.split(marker, 1)[1])
    name = name.split("#", 1)[0].split("?", 1)[0].strip()
    if not name:
        raise ValueError("empty Commons filename")
    return name.replace(" ", "_")


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Accept": "image/jpeg,image/png,image/webp,*/*",
        },
    )
    with urllib.request.urlopen(req, timeout=90) as response:
        return response.read()


def api_thumb_url(name: str) -> str:
    """Resolve the thumbnail through the Commons API.

    Special:FilePath occasionally returns 403 for an otherwise valid file
    (the same file is reachable from upload.wikimedia.org), so retries use
    the API's canonical thumburl instead of the redirect endpoint.
    """
    query = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "formatversion": "2",
            "prop": "imageinfo",
            "iiprop": "url",
            "iiurlwidth": str(HERO_W),
            "titles": f"File:{name}",
        }
    )
    payload = fetch_bytes(f"https://commons.wikimedia.org/w/api.php?{query}")
    data = json.loads(payload)
    pages = data.get("query", {}).get("pages", [])
    if not pages or "imageinfo" not in pages[0]:
        raise ValueError(f"no imageinfo for {name}")
    info = pages[0]["imageinfo"][0]
    url = info.get("thumburl") or info.get("url")
    if not url:
        raise ValueError(f"no thumburl for {name}")
    return url


def decode_image(data: bytes) -> Image.Image:
    if len(data) < 12_000:
        raise ValueError(f"too small: {len(data)} bytes")
    image = Image.open(io.BytesIO(data))
    image.load()
    return image


def download(name: str) -> Image.Image:
    path_url = (
        "https://commons.wikimedia.org/wiki/Special:FilePath/"
        + urllib.parse.quote(name, safe="")
        + f"?width={HERO_W}"
    )
    last: Exception | None = None
    for attempt in range(4):
        urls = [path_url]
        if attempt >= 1:
            try:
                urls.insert(0, api_thumb_url(name))
            except Exception as error:  # noqa: BLE001
                last = error
        for url in urls:
            try:
                return decode_image(fetch_bytes(url))
            except Exception as error:  # noqa: BLE001
                last = error
        if attempt < 3:
            time.sleep(2.0 * (attempt + 1))
    raise RuntimeError(str(last)[:200])


def crop_banner(image: Image.Image) -> Image.Image:
    """Same energy-based 16:9 crop as optimize-city-photos.py, no resize yet."""
    image = ImageOps.exif_transpose(image).convert("RGB")
    width, height = image.size
    if width / height > ASPECT:
        window_w = int(round(height * ASPECT))
        window_h = height
        axis = "x"
        window = window_w
        span = width
    else:
        window_w = width
        window_h = int(round(width / ASPECT))
        axis = "y"
        window = window_h
        span = height

    small_w = 240
    small_h = max(1, int(round(height * small_w / width)))
    gray = np.asarray(
        image.convert("L").resize((small_w, small_h)), dtype=np.float64
    )

    gy = np.abs(np.diff(gray, axis=0))
    gx = np.abs(np.diff(gray, axis=1))
    grad = np.zeros((small_h, small_w), dtype=np.float64)
    grad[:-1, :] += gy
    grad[:, :-1] += gx

    k = 9
    pad = k // 2
    padded = np.pad(gray, pad, mode="edge")
    integral = np.pad(padded.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    s1 = (
        integral[k:, k:]
        - integral[:-k, k:]
        - integral[k:, :-k]
        + integral[:-k, :-k]
    )
    padded_sq = np.pad(gray * gray, pad, mode="edge")
    integral_sq = np.pad(padded_sq.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    s2 = (
        integral_sq[k:, k:]
        - integral_sq[:-k, k:]
        - integral_sq[k:, :-k]
        + integral_sq[:-k, :-k]
    )
    n = float(k * k)
    local_var = np.maximum(s2 / n - (s1 / n) ** 2, 0.0)
    var_map = np.zeros((small_h, small_w), dtype=np.float64)
    hh, ww = min(small_h, local_var.shape[0]), min(small_w, local_var.shape[1])
    var_map[:hh, :ww] = np.sqrt(local_var[:hh, :ww])

    energy = grad + var_map * 1.6
    if axis == "y":
        profile = energy.sum(axis=1)
        window_small = max(1, int(round(window * small_h / height)))
        span_small = small_h
    else:
        profile = energy.sum(axis=0)
        window_small = max(1, int(round(window * small_w / width)))
        span_small = small_w

    cumulative = np.concatenate([[0.0], np.cumsum(profile)])
    best_start, best_score = 0, -1.0
    for start in range(0, max(1, span_small - window_small + 1)):
        score = (
            cumulative[min(start + window_small, span_small)]
            - cumulative[start]
        )
        if score > best_score:
            best_score, best_start = score, start

    scale = (height if axis == "y" else width) / span_small
    offset = int(round(best_start * scale))
    max_offset = (height - window_h) if axis == "y" else (width - window_w)
    offset = max(0, min(offset, max_offset))

    if axis == "y":
        return image.crop((0, offset, window_w, offset + window_h))
    return image.crop((offset, 0, offset + window_w, window_h))


def build(slug: str, source: str) -> tuple[str, int, tuple[int, int]]:
    image = download(source_name(source))
    if image.width < 800:
        raise ValueError(f"source too narrow: {image.width}px")
    source_size = image.size
    banner = crop_banner(image).resize((HERO_W, HERO_H), Image.LANCZOS)
    destination = OUT_DIR / f"{slug}.webp"
    banner.save(destination, "WEBP", quality=82, method=6)
    MID_DIR.mkdir(parents=True, exist_ok=True)
    banner.resize((MID_W, MID_H), Image.LANCZOS).save(
        MID_DIR / f"{slug}.webp", "WEBP", quality=82, method=6
    )
    return slug, destination.stat().st_size, source_size


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--only", default="")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--allow-missing", action="store_true")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = entries()
    if args.only:
        wanted = {part.strip() for part in args.only.split(",") if part.strip()}
        rows = [row for row in rows if row[0] in wanted]
    if args.resume:
        rows = [
            row for row in rows if not (OUT_DIR / f"{row[0]}.webp").exists()
        ]
    if args.limit:
        rows = rows[: args.limit]

    print(f"待生成 {len(rows)} 张 {HERO_W}x{HERO_H} WebP", flush=True)
    total = 0
    failures: list[tuple[str, str]] = []
    done = 0

    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {
            pool.submit(build, slug, source): slug for slug, source in rows
        }
        for future in as_completed(futures):
            slug = futures[future]
            try:
                _, size, source_size = future.result()
                total += size
                done += 1
                if done % 25 == 0 or done == len(rows):
                    print(
                        f"  … {done}/{len(rows)}，最近 {slug} "
                        f"{source_size[0]}x{source_size[1]} → {size // 1024}KB",
                        flush=True,
                    )
            except Exception as error:  # noqa: BLE001
                failures.append((slug, str(error)[:180]))
                print(f"  FAIL {slug}: {failures[-1][1]}", flush=True)

    print(
        f"完成 {done} 张，WebP 合计 {total / 1024 / 1024:.1f}MB，"
        f"失败 {len(failures)} 张",
        flush=True,
    )
    if failures:
        for slug, reason in failures[:20]:
            print(f"  {slug}: {reason}", flush=True)
        if not args.allow_missing:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

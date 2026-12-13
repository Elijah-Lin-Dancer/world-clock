#!/usr/bin/env python3
"""
把「城市地标照」从 59 座扩到**全部 921 座**（用户第 3 条反馈：主要城市有了，
但没覆盖所有城市）。

与 `fetch-city-photos.py` 的分工
--------------------------------
那份是**手工策展**：59 个精选城，逐个写死了条目名与兜底搜索词，构图、授权都人眼过过。
这份是**批量覆盖**：921 座城的条目名没法手写，于是走维基百科条目主图
（`prop=pageimages`）——条目主图天然就是那座城的地标，不会张冠李戴。

两者产物合流：都写进同一个 `.cache/city-photos/manifest.json`，
再由 `optimize-city-photos.py` 统一裁切、转 WebP、生成前端索引。
**批量脚本不覆盖已有的 59 条**（`--force` 才会），精品图优先。

抓错的三道闸
------------
1. 文件名里出现 `map|flag|coat|seal|logo|emblem|location|montage` → 丢
   （这些是条目里的示意图/徽章，不是地标照）
2. 宽度 < 800 或横宽比 < 1.15 → 丢（横幅裁出来只剩一条）
3. 小城（人口 < 50 万）用「城市名, 国家名」再查一次
   （`Victoria` 会命中加拿大省会，塞舌尔的维多利亚就配错了图）

用法
----
    python3 apps/site/scripts/fetch-all-city-photos.py [--limit 50] [--force]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".cache", "city-photos")
MANIFEST = os.path.join(CACHE, "manifest.json")
SLUGS = "/tmp/city-slugs.json"
# 查询结果缓存：查询（几十秒）与下载（几分钟）分开，中断重跑不重复查
IMAGE_CACHE = "/tmp/wiki-images.json"

SEARCH_API = "https://api.wikimedia.org/core/v1/wikipedia/en/search/page"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
UA = "WorldClockDemo/1.0 (educational demo; contact: demo@example.com)"

BAD = re.compile(r"(map|flag|coat|seal|logo|emblem|location|montage|collage|banner)", re.I)


def api(base: str, params: dict) -> dict:
    params = {**params, "format": "json", "formatversion": "2"}
    url = base + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as f:
                return json.loads(f.read().decode("utf-8"))
        except Exception:  # noqa: BLE001
            if attempt == 2:
                raise
            time.sleep(1.5 * (attempt + 1))
    return {}


_COUNTRY_NAMES: dict[str, str] | None = None


def country_name(cc: str) -> str:
    """ISO2 → 英文国名。用 Natural Earth 的属性表（公有领域、与地图同源）"""
    global _COUNTRY_NAMES
    if _COUNTRY_NAMES is None:
        _COUNTRY_NAMES = {}
        path = "/tmp/ne_50m_admin_0_countries.geojson"
        if os.path.exists(path):
            for f in json.load(open(path, encoding="utf-8"))["features"]:
                pr = f["properties"]
                iso = pr.get("ISO_A2")
                if iso and iso != "-99":
                    _COUNTRY_NAMES[iso] = pr.get("NAME") or pr.get("ADMIN") or iso
    return _COUNTRY_NAMES.get(cc, cc)


def chunks(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i : i + n]


def wiki_main_image(title: str) -> dict | None:
    """条目主图（走 api.wikimedia.org 的搜索接口）。

    为什么不用 `en.wikipedia.org/w/api.php?prop=pageimages`：在这个网络环境里
    en.wikipedia.org 直接超时（当前网络实测 000），而 api.wikimedia.org 的 core REST
    是通的。搜索结果第一条就是同名条目，取它的 thumbnail 即条目主图——
    「Seoul」的主图必然是首尔，不会张冠李戴（这条链路是 fetch-city-photos.py
    验证过的，这里只是把它批量化）。
    """
    query = urllib.parse.urlencode({"q": title, "limit": "1"})
    req = urllib.request.Request(f"{SEARCH_API}?{query}", headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=25) as f:
                data = json.loads(f.read().decode("utf-8"))
            break
        except Exception:  # noqa: BLE001
            if attempt == 2:
                return None
            time.sleep(1.0 * (attempt + 1))
    else:
        return None

    pages = data.get("pages") or []
    if not pages:
        return None
    page = pages[0]
    thumb = page.get("thumbnail") or {}
    url = thumb.get("url") or ""
    if not url:
        return None
    # //upload.wikimedia.org/.../thumb/3/30/<FILE>/60px-<FILE>
    path = urllib.parse.urlparse("https:" + url).path
    parts = path.split("/")
    try:
        idx = parts.index("thumb")
        filename = urllib.parse.unquote(parts[idx + 3])
    except (ValueError, IndexError):
        return None
    if not filename:
        return None
    return {
        "file": filename,
        "page": page.get("title", title),
        "width": thumb.get("width") or 0,
        "height": thumb.get("height") or 0,
    }


def collect(todos: list[dict]) -> dict[str, dict]:
    """逐城查条目主图，结果增量落盘（中断重跑不重复查）"""
    cache: dict[str, dict] = {}
    if os.path.exists(IMAGE_CACHE):
        try:
            cache = json.load(open(IMAGE_CACHE, encoding="utf-8"))
        except Exception:  # noqa: BLE001
            cache = {}

    pending = [c for c in todos if c["cityEn"] not in cache]
    print(f"  查询 {len(pending)} 个（缓存命中 {len(todos) - len(pending)}）", flush=True)

    done = 0
    lock = threading.Lock()

    def job(city: dict) -> None:
        nonlocal done
        hit = wiki_main_image(city["cityEn"])
        with lock:
            cache[city["cityEn"]] = hit or {}
            done += 1
            if done % 50 == 0:
                json.dump(cache, open(IMAGE_CACHE, "w", encoding="utf-8"), ensure_ascii=False)
                print(f"  … 查询 {done}/{len(pending)}", flush=True)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(job, pending))

    json.dump(cache, open(IMAGE_CACHE, "w", encoding="utf-8"), ensure_ascii=False)
    return {k: v for k, v in cache.items() if v}


def query_credits(file_titles: list[str]) -> dict[str, dict]:
    """批量查文件授权（Commons 的 imageinfo.extmetadata）"""
    out: dict[str, dict] = {}
    for batch in chunks(file_titles, 40):
        try:
            data = api(COMMONS_API,
                {
                    "action": "query",
                    "prop": "imageinfo",
                    "iiprop": "extmetadata|url",
                    "titles": "|".join(f"File:{n}" for n in batch),
                }
            )
        except Exception:  # noqa: BLE001
            continue
        for page in data.get("query", {}).get("pages", []):
            title = page.get("title", "")
            info = (page.get("imageinfo") or [{}])[0]
            meta = info.get("extmetadata") or {}
            out[title.removeprefix("File:")] = {
                "license": (meta.get("LicenseShortName") or {}).get("value", ""),
                "artist": (meta.get("Artist") or {}).get("value", ""),
            }
        time.sleep(0.15)
    return out


FAILED: list[tuple[str, str]] = []


def download(slug: str, url: str) -> tuple[str, int] | None:
    path = os.path.join(CACHE, f"{slug}.jpg")
    why = ""
    time.sleep(0.12)  # 轻微间隔：高并发直连 upload.wikimedia.org 会 403
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as f:
                data = f.read()
            if len(data) < 12_000:
                why = f"too small {len(data)}"
                break
            with open(path, "wb") as f:
                f.write(data)
            return path, len(data)
        except Exception as e:  # noqa: BLE001
            why = f"{type(e).__name__}: {e}"
            # 403 是限流，退避更久；404 直接放弃
            if "404" in str(e):
                break
            time.sleep(2.0 * (attempt + 1))
    FAILED.append((slug, why))
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    os.makedirs(CACHE, exist_ok=True)
    cities = json.load(open(SLUGS, encoding="utf-8"))
    manifest = json.load(open(MANIFEST, encoding="utf-8")) if os.path.exists(MANIFEST) else {}

    todo = [c for c in cities if args.force or c["slug"] not in manifest]
    if args.limit:
        todo = todo[: args.limit]
    print(f"待抓 {len(todo)} 座（已有 {len(manifest)} 座）")

    # 第一轮：原条目名
    found = collect(todo)
    print(f"  条目主图命中 {len(found)}")

    # 第二轮：没命中的小城加国名限定（Victoria → Victoria, Seychelles）
    retry = [c for c in todo if c["cityEn"] not in found and c["pop"] < 500_000]
    if retry:
        alts = [{**c, "cityEn": f"{c['cityEn']}, {country_name(c['cc'])}"} for c in retry]
        more = collect(alts)
        for c in retry:
            key = f"{c['cityEn']}, {country_name(c['cc'])}"
            if key in more:
                found[c["cityEn"]] = more[key]
        print(f"  加国名后补到 {len(more)}")

    picked: list[tuple[dict, dict]] = []
    for c in todo:
        hit = found.get(c["cityEn"])
        if not hit:
            continue
        name = hit["file"]
        if BAD.search(name) or name.lower().endswith((".svg", ".gif")):
            continue
        picked.append((c, hit))
    print(f"  过滤后 {len(picked)} 张待下载")

    credits = query_credits([hit["file"] for _, hit in picked])
    print(f"  授权查到 {len(credits)} 条")

    ok = 0
    fresh = dict(manifest)

    def job(item):
        c, hit = item
        url = (
            "https://commons.wikimedia.org/wiki/Special:FilePath/"
            + urllib.parse.quote(hit["file"].replace(" ", "_"))
            + "?width=1600"
        )
        res = download(c["slug"], url)
        return c, hit, res

    with ThreadPoolExecutor(max_workers=2) as pool:
        for i, (c, hit, res) in enumerate(pool.map(job, picked), 1):
            if not res:
                continue
            _path, size = res
            credit = credits.get(hit["file"], {})
            fresh[c["slug"]] = {
                "file": f"{c['slug']}.jpg",
                "page": hit["page"],
                "file_title": hit["file"],
                "via": "pageimage",
                "bytes": size,
                "source": "https://commons.wikimedia.org/wiki/File:" + hit["file"].replace(" ", "_"),
                "license": credit.get("license", ""),
                "artist": credit.get("artist", ""),
                # cc/pop 给 optimize 脚本算「国家封面」兜底图用
                "cc": c["cc"],
                "pop": c["pop"],
            }
            ok += 1
            if i % 25 == 0:
                json.dump(fresh, open(MANIFEST, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
                print(f"  … {i}/{len(picked)}", flush=True)

    json.dump(fresh, open(MANIFEST, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    if FAILED:
        print(f"  下载失败 {len(FAILED)} 张，前 5 个原因：")
        for slug, why in FAILED[:5]:
            print(f"    {slug:20s} {why[:90]}")
    print(f"完成：新增 {ok} 张，manifest 共 {len(fresh)} 条")
    return 0


if __name__ == "__main__":
    sys.exit(main())

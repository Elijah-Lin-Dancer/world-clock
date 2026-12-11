#!/usr/bin/env python3
"""为信息卡抓取城市地标照（Wikimedia，公有领域 / CC 授权）。

取图链路（两次尝试，先准后广）
------------------------------
1. **条目主图**：`api.wikimedia.org` 的搜索接口返回维基百科条目的主图 URL。
   「Seoul」条目的主图必然是首尔，所以这一步天然不会张冠李戴——这是把
   「Commons 全文搜图」换掉的原因：搜索排序会把「Han River Bridge in Vietnam」
   排到首尔第一张，配错城市比没图更糟。
2. **Commons 搜索兜底**：条目主图缺失或被过滤（旗帜/徽章/地图/SVG）时，
   退回 Commons 搜索，但**要求文件名里出现城市名 token**，否则丢弃。

下载走 `commons.wikimedia.org/wiki/Special:FilePath/<真实文件名>?width=N`：
`upload.wikimedia.org` 直链对脚本 UA 返回 403（robot policy），而 Special:FilePath
是官方给外链用的重定向入口，稳定可用。

质量与授权
----------
只要横向构图（宽/高 >= 1.2）、原图宽 >= 800。每张图的文件名、Commons 文件页、
作者与授权写进 manifest.json——CC BY-SA 类协议要求署名，信息卡底部会显示。

用法
----
    python3 apps/site/scripts/fetch-city-photos.py [--only dubai,paris] [--force] [--validate]

产物
----
    apps/site/public/city-photos/<slug>.jpg
    apps/site/public/city-photos/manifest.json
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

COMMONS_API = "https://commons.wikimedia.org/w/api.php"
WIKI_API = "https://api.wikimedia.org/core/v1/wikipedia/en/search/page"
UA = "WorldClockDemo/1.0 (educational demo; contact: demo@example.com)"
# 原图进 .cache（已被 .gitignore 忽略、也不会被打进 dist）；成品 WebP 由
# optimize-city-photos.py 输出到 public/city-photos。
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".cache", "city-photos")

# slug -> (维基百科条目名, Commons 兜底搜索词)
# key **必须是 tz-core 的真实 slug**（citySlug(cityEn) 生成：`New Delhi`→`new-delhi`）。
# main() 的 --validate 会先核对，写错 key 会中止而不是静默生成没人引用的图。
TARGETS: dict[str, tuple[str, str]] = {
    # 球上默认显示的 16 个 featured 代表城 —— 优先级最高
    "beijing": ("Beijing", "Tiananmen Gate Beijing"),
    "tokyo": ("Tokyo", "Tokyo Tower skyline"),
    "singapore": ("Singapore", "Marina Bay Sands skyline Singapore"),
    "new-delhi": ("New Delhi", "India Gate Delhi"),
    "dubai": ("Dubai", "Burj Khalifa Dubai skyline"),
    "moscow": ("Moscow", "Saint Basil Cathedral Moscow"),
    "berlin": ("Berlin", "Brandenburg Gate Berlin"),
    "paris": ("Paris", "Eiffel Tower Paris"),
    "london": ("London", "Big Ben Westminster London"),
    "johannesburg": ("Johannesburg", "Johannesburg skyline CBD"),
    "sao-paulo": ("São Paulo", "Sao Paulo skyline"),
    "new-york": ("New York City", "Manhattan skyline New York"),
    "chicago": ("Chicago", "Chicago skyline river"),
    "los-angeles": ("Los Angeles", "Los Angeles skyline downtown"),
    "sydney": ("Sydney", "Sydney Opera House Harbour"),
    "auckland": ("Auckland", "Auckland skyline Sky Tower"),
    # 其余数据里真实存在的重要城市
    "hong-kong": ("Hong Kong", "Victoria Harbour Hong Kong skyline"),
    "seoul": ("Seoul", "Seoul skyline Han River"),
    "bangkok": ("Bangkok", "Bangkok skyline Chao Phraya"),
    "istanbul": ("Istanbul", "Istanbul Bosphorus skyline"),
    "cairo": ("Cairo", "Cairo skyline Nile"),
    "rome": ("Rome", "Rome skyline Colosseum"),
    "madrid": ("Madrid", "Madrid skyline Gran Via"),
    "toronto": ("Toronto", "Toronto skyline CN Tower"),
    "mexico-city": ("Mexico City", "Mexico City skyline"),
    "buenos-aires": ("Buenos Aires", "Buenos Aires skyline"),
    "vancouver": ("Vancouver", "Vancouver skyline mountains"),
    "honolulu": ("Honolulu", "Honolulu Waikiki skyline"),
    "reykjavik": ("Reykjavík", "Reykjavik skyline Hallgrimskirkja"),
    "helsinki": ("Helsinki", "Helsinki Cathedral skyline"),
    "stockholm": ("Stockholm", "Stockholm Gamla Stan skyline"),
    "oslo": ("Oslo", "Oslo skyline Opera House"),
    "copenhagen": ("Copenhagen", "Copenhagen Nyhavn"),
    "amsterdam": ("Amsterdam", "Amsterdam canal houses"),
    "brussels": ("Brussels", "Brussels Grand Place"),
    "vienna": ("Vienna", "Vienna skyline Stephansdom"),
    "prague": ("Prague", "Prague Charles Bridge"),
    "warsaw": ("Warsaw", "Warsaw skyline"),
    "athens": ("Athens", "Acropolis Athens"),
    "lisbon": ("Lisbon", "Lisbon skyline Tejo"),
    "dublin": ("Dublin", "Dublin skyline Liffey"),
    "zurich": ("Zurich", "Zurich skyline lake"),
    "karachi": ("Karachi", "Karachi skyline"),
    "dhaka": ("Dhaka", "Dhaka skyline"),
    "jakarta": ("Jakarta", "Jakarta skyline"),
    "manila": ("Manila", "Manila skyline Makati"),
    "kuala-lumpur": ("Kuala Lumpur", "Petronas Towers Kuala Lumpur"),
    "taipei": ("Taipei", "Taipei 101 skyline"),
    "nairobi": ("Nairobi", "Nairobi skyline"),
    "lagos": ("Lagos", "Lagos skyline Nigeria"),
    "accra": ("Accra", "Accra skyline"),
    "casablanca": ("Casablanca", "Casablanca Hassan II Mosque"),
    "santiago": ("Santiago de Chile", "Santiago Chile skyline Andes"),
    "lima": ("Lima", "Lima skyline"),
    "bogota": ("Bogotá", "Bogota skyline"),
    "havana": ("Havana", "Havana Malecon"),
    "denver": ("Denver", "Denver skyline mountains"),
    "perth": ("Perth", "Perth skyline Swan River"),
    "brisbane": ("Brisbane", "Brisbane skyline"),
}

# 条目主图不可用时的**手工指定**（城标类条目主图常是区旗/徽章，搜索又容易被
# 「船」「地图」这类同名文件干扰）。这里写的是 Commons 上的真实文件名，必须存在——
# 只收已经实测能下到、且肉眼确认是该城市景色的文件。
OVERRIDES: dict[str, str] = {
    "hong-kong": "Hong Kong Skyline Restitch - Dec 2007.jpg",
    # 下面两张是条目主图偏弱（芬兰堡/公园绿地，看不出城市）后替换的
    "helsinki": "Helsinki Senate Square and Helsinki Cathedral in May 2026.jpg",
    "manila": "Makati, Metro Manila skyline - Flickr.jpg",
}

# 这些文件名说明「这不是一张城市风景照」，必须丢弃
BAD_NAME = re.compile(
    r"(flag|coat[_-]?of[_-]?arms|emblem|seal[_-]|logo|locator|map[_-]|"
    r"\.svg|\.gif|\.tif)",
    re.IGNORECASE,
)

_TRANSLIT = {
    "ø": "o", "æ": "ae", "œ": "oe", "ß": "ss", "đ": "d",
    "ð": "d", "þ": "th", "ł": "l", "ș": "s", "ț": "t", "ı": "i", "ŋ": "n",
}


def _city_slug(name: str) -> str:
    """复刻 packages/tz-core/src/slug.ts 的 citySlug()，用来核对 key。"""
    s = unicodedata.normalize("NFD", name)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = "".join(_TRANSLIT.get(c, c) for c in s)
    s = re.sub(r"['’.]", "", s)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def load_known_slugs() -> set[str]:
    here = os.path.dirname(os.path.abspath(__file__))
    src_path = os.path.normpath(
        os.path.join(here, "..", "..", "..", "packages", "tz-core", "src", "generated", "cities.ts")
    )
    with open(src_path, "r", encoding="utf-8") as f:
        src = f.read()
    rows = re.findall(r"\['([^']+)','([^']+)'", src)
    return {_city_slug(city) for _zone, city in rows}


def http_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def wiki_main_image(title: str) -> tuple[str, str] | None:
    """返回 (Commons 文件名, 条目名)；拿不到返回 None。"""
    query = urllib.parse.urlencode({"q": title, "limit": "1"})
    data = http_json(f"{WIKI_API}?{query}")
    pages = data.get("pages") or []
    if not pages:
        return None
    page = pages[0]
    thumb = page.get("thumbnail") or {}
    url = thumb.get("url") or ""
    if not url:
        return None
    # URL 形如 //thumb.wikimedia.org/wikipedia/commons/thumb/3/30/<FILE>/60px-<FILE>
    # 倒数第二段才是原始文件名（最后一段是带 NNpx- 前缀的缩略图名）
    path = urllib.parse.urlparse("https:" + url).path
    parts = path.split("/")
    try:
        idx = parts.index("thumb")
        filename = urllib.parse.unquote(parts[idx + 3])
    except (ValueError, IndexError):
        return None
    if not filename or BAD_NAME.search(filename):
        return None
    return filename, page.get("title", title)


def commons_search_image(query: str, city_tokens: list[str]) -> str | None:
    """Commons 搜索结果里挑一张文件名含城市名的横构图。"""
    params = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "generator": "search",
            "gsrsearch": query,
            "gsrnamespace": "6",
            "gsrlimit": "20",
            "prop": "imageinfo",
            "iiprop": "url|size",
        }
    )
    data = http_json(f"{COMMONS_API}?{params}")
    pages = list(((data.get("query") or {}).get("pages") or {}).values())
    for p in pages:
        title = p.get("title", "").replace("File:", "")
        if BAD_NAME.search(title):
            continue
        low = title.lower()
        if not any(tok and tok.lower() in low for tok in city_tokens):
            continue  # 文件名不含城市名 → 很可能张冠李戴
        info = (p.get("imageinfo") or [{}])[0]
        w, h = info.get("width") or 0, info.get("height") or 0
        if w < 800 or h <= 0 or w / h < 1.2:
            continue
        return title
    return None


def file_meta(filename: str) -> dict:
    """取授权与作者，供信息卡署名。拿不到就让上层降级。"""
    params = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "titles": f"File:{filename}",
            "prop": "imageinfo",
            "iiprop": "extmetadata|url",
        }
    )
    try:
        data = http_json(f"{COMMONS_API}?{params}")
        pages = list(((data.get("query") or {}).get("pages") or {}).values())
        info = (pages[0].get("imageinfo") or [{}])[0] if pages else {}
        meta = info.get("extmetadata") or {}

        def val(key: str) -> str:
            return ((meta.get(key) or {}).get("value") or "").strip()

        return {
            "source": info.get("descriptionurl", ""),
            "license": val("LicenseShortName"),
            "artist": val("Artist"),
        }
    except Exception:  # noqa: BLE001
        return {"source": "", "license": "", "artist": ""}


def download(filename: str, dest: str, width: int, attempt: int = 0) -> int:
    url = (
        "https://commons.wikimedia.org/wiki/Special:FilePath/"
        + urllib.parse.quote(filename)
        + f"?width={width}"
    )
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        if len(data) < 10_000:
            raise ValueError(f"too small: {len(data)}B")
        with open(dest, "wb") as f:
            f.write(data)
        return len(data)
    except Exception as e:  # noqa: BLE001
        if attempt < 2:
            time.sleep(2.5 * (attempt + 1))
            return download(filename, dest, width, attempt + 1)
        raise e


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="", help="逗号分隔的 slug，只处理这些")
    ap.add_argument("--width", type=int, default=1000, help="下载宽度")
    ap.add_argument("--force", action="store_true", help="已存在也重新抓")
    ap.add_argument("--validate", action="store_true", help="只核对 slug，不下载")
    args = ap.parse_args()

    known = load_known_slugs()
    unknown = sorted(k for k in TARGETS if k not in known)
    if unknown:
        print(f"⚠️  {len(unknown)} 个 key 不是 tz-core 的真实 slug：{', '.join(unknown)}")
        if not args.only and not args.validate:
            print("   → 已中止。修正 TARGETS 或加 --only。")
            return 2
    if args.validate:
        print(f"✅ TARGETS {len(TARGETS)} 条，其中 {len(TARGETS) - len(unknown)} 条对得上真实城市")
        return 0

    os.makedirs(OUT_DIR, exist_ok=True)
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    manifest: dict = {}
    if os.path.exists(manifest_path):
        # 注意：--force 也不能清空整个 manifest——配 --only 时只该覆盖被处理的那几条，
        # 否则重抓一个城市会丢掉其余 58 条的署名信息。
        with open(manifest_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)

    only = {s.strip() for s in args.only.split(",") if s.strip()}
    targets = {k: v for k, v in TARGETS.items() if not only or k in only}

    ok = skip = fail = 0
    for slug, (title, fallback_query) in targets.items():
        dest = os.path.join(OUT_DIR, f"{slug}.jpg")
        if os.path.exists(dest) and not args.force and slug in manifest:
            print(f"  skip  {slug}")
            skip += 1
            continue
        try:
            # 三级降级：手工指定 → 条目主图 → Commons 搜索。
            # 任何一级下载失败（404/502/403）都往下一级走，不整体判失败。
            plans: list[tuple[str, str, str]] = []
            override = OVERRIDES.get(slug)
            if override:
                plans.append((override, title, "pin"))
            main = wiki_main_image(title)
            if main:
                plans.append((main[0], main[1], "main"))

            filename = page_title = via = ""
            size = 0
            for cand_file, cand_page, cand_via in plans:
                try:
                    size = download(cand_file, dest, args.width)
                    filename, page_title, via = cand_file, cand_page, cand_via
                    break
                except Exception:  # noqa: BLE001
                    continue

            if not filename:
                # 前两级都不行 → 搜索兜底（要求文件名含城市名 token）
                city_tokens = [title] + title.split()
                fn = commons_search_image(fallback_query, city_tokens)
                if fn:
                    size = download(fn, dest, args.width)
                    filename, page_title, via = fn, title, "search"

            if not filename:
                print(f"  MISS  {slug:16s} 三级取图均失败")
                fail += 1
                continue
            meta = file_meta(filename)
            manifest[slug] = {
                "file": f"{slug}.jpg",
                "page": page_title,
                "file_title": filename,
                "via": via,
                "bytes": size,
                **meta,
            }
            print(f"  ok    {slug:16s} {size // 1024:4d}KB [{via}] {filename[:52]}")
            ok += 1
        except Exception as e:  # noqa: BLE001
            print(f"  FAIL  {slug:16s} {str(e)[:70]}")
            fail += 1
        time.sleep(1.0)

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(manifest.items())), f, ensure_ascii=False, indent=2)

    print(f"\n完成：ok={ok} skip={skip} fail={fail}  manifest={len(manifest)} 条")
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""
生成国家页的「本国地图」SVG：`apps/site/public/country-maps/{slug}.svg`。

用户第 3 条反馈：「对所有国家的详情页加上本国的地图，地图上还要包括其所有
城市以及区域划分界限」。

图上有什么（自下而上）：
  1. 国土填充（极淡的青，只做「这里是这个国家」的底）
  2. 时区色带 —— 每个 UTC 偏移一块颜色，**这是站点主题最该画的一层**
  3. 一级行政区界线（省/州界，细线）
  4. 国界（亮线）
  5. 全部城市点（本站在收录的城市，含中文名）+ 人口 top N 的城市名

## 为什么中国页没有国界与省界

《地图管理条例》规定公开使用的地图须经审核；而 Natural Earth 的国界是
de facto 口径（藏南等争议段与我国主张不一致）。把这样一份中国边界图
发到公网上，是比「格陵兰被当国家」严重得多的问题。
所以 `NO_POLITICAL_BORDER` 里的国家只画**时区色带 + 城市点 + 经纬网**：
不画国界、不画省界，图下注明「示意」。信息上并不缺（城市一个不少），
政治上零风险——这是本次刻意做的取舍，改动前请先想清楚。

用法（数据源都是公有领域，与 earth-mask 同源）：
    cd /tmp && curl -sSLo ne_50m_admin_1_lines.geojson \\
      https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_50m_admin_1_states_provinces_lines.geojson
    python3 apps/site/scripts/gen-country-maps.py
"""

import ast
import colorsys
import json
import math
import re
import sys
from pathlib import Path

from shapely.geometry import shape, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "apps/site/public/country-maps"
COUNTRIES_GEO = Path("/tmp/ne_50m_admin_0_countries.geojson")
ADMIN1_GEO = Path("/tmp/ne_50m_admin_1_lines.geojson")
TZ_GEO = Path("/tmp/ne_10m_time_zones.geojson")
CITIES_TS = ROOT / "packages/tz-core/src/generated/cities.ts"
CITIES_FULL_TS = ROOT / "packages/tz-core/src/generated/cities-full.ts"
COUNTRIES_TS = ROOT / "packages/tz-core/src/generated/countries.ts"

W = 1000
PAD = 34
SIMPLIFY = 0.12

# 只画时区 + 城市，不画任何政治边界（见文件头说明）
NO_POLITICAL_BORDER = {"china"}

# 城市名标注数量：再多就糊成一团
LABEL_TOP = 12


def slug_iso_map():
    """从 tz-core 的国家表里取 (slug, ISO2)，与页面共用同一份清单"""
    src = COUNTRIES_TS.read_text(encoding="utf-8")
    out = {}
    for m in re.finditer(r"\[\s*'([A-Z]{2})',\s*'((?:[^'\\]|\\.)*)',\s*'([a-z-]+)'", src):
        iso, _name, slug = m.group(1), m.group(2), m.group(3)
        out[slug] = iso
    return out


def load_cities():
    """解析 cities.ts / cities-full.ts 的元组行（ast 比正则稳：名字里有撇号）

    返回 {cc: [ {name, zh, lat, lng, pop} ]}
    """
    cities = {}
    for path, has_alias in ((CITIES_TS, True), (CITIES_FULL_TS, False)):
        text = path.read_text(encoding="utf-8")
        for line in text.splitlines():
            line = line.strip()
            if not line.startswith("[") or not line.endswith("],"):
                continue
            try:
                row = ast.literal_eval(line.rstrip(","))
            except (ValueError, SyntaxError):
                continue
            if not isinstance(row, (list, tuple)) or len(row) < 6:
                continue
            try:
                lat, lng, pop = float(row[3]), float(row[4]), float(row[5] or 0)
            except (TypeError, ValueError):
                continue
            cc = row[2]
            name = row[1]
            zh = row[7] if has_alias and len(row) > 7 else (row[6] if not has_alias else "")
            entry = {"name": name, "zh": zh or "", "lat": lat, "lng": lng, "pop": pop}
            cities.setdefault(cc, []).append(entry)
    for cc in cities:
        # 同一座城可能同时出现在 featured 与扩展表（不同 zone），按键去重
        seen = {}
        for c in cities[cc]:
            seen[(round(c["lat"], 2), round(c["lng"], 2), c["name"])] = c
        cities[cc] = sorted(seen.values(), key=lambda c: -c["pop"])
    return cities


def unwrap(lng, ref):
    """把经度展开到以 ref 为中心的连续区间（俄罗斯楚科奇、美国阿留申要用）"""
    while lng - ref > 180:
        lng -= 360
    while lng - ref < -180:
        lng += 360
    return lng


def rings_of(geom):
    if geom.is_empty:
        return
    if geom.geom_type == "Polygon":
        yield list(geom.exterior.coords)
        for hole in geom.interiors:
            yield list(hole.coords)
    elif geom.geom_type == "MultiPolygon":
        for poly in geom.geoms:
            yield list(poly.exterior.coords)
            for hole in poly.interiors:
                yield list(hole.coords)


def lines_of(geom):
    if geom.is_empty:
        return
    gt = geom.geom_type
    if gt in ("LineString", "LinearRing"):
        yield list(geom.coords)
    elif gt == "MultiLineString":
        for g in geom.geoms:
            yield list(g.coords)
    elif gt in ("Polygon", "MultiPolygon"):
        for r in rings_of(geom):
            yield r


def fmt(v):
    return f"{v:.1f}"


def tz_color(zone_hours):
    """偏移 → 颜色：西边青、东边琥珀，一眼看出「这个国家横跨几种时间」

    输出 hex 而不是 hsl()/rgba()：这两个函数在部分 SVG 渲染器（图床、邮件、
    导出工具）里直接失效，而失效的表现是**整块变黑**，比配色难看严重得多。
    """
    # 按偏移本身取色相（每 1h 约 16°），跨度足够大：美国 −10…−5 落在品红到青，
    # 俄罗斯 +2…+12 落在青到橙，一眼能数出「跨了几个时区」。
    # 早先按 (z+12)/26 线性映射，美国那 5 个时区只分到 30° 色相，全是一水青绿。
    hue = (205 - zone_hours * 16) % 360
    r, g, b = colorsys.hls_to_rgb(hue / 360.0, 0.58, 0.82)
    return "#%02x%02x%02x" % (int(r * 255), int(g * 255), int(b * 255))


def build_slug(slug, iso, countries_by_iso, admin1_by_iso, tz_shapes, cities, lang="zh"):
    feats = [f for f in countries_by_iso.get(iso, [])]
    if not feats:
        print(f"  ! {slug}: Natural Earth 里没有 {iso}", file=sys.stderr)
        return None

    geom = unary_union([f["geometry"] for f in feats])
    city_list = cities.get(iso, [])
    if not city_list:
        print(f"  ! {slug}: 没有城市", file=sys.stderr)
        return None

    # 以人口最大的城市为经度基准，避免跨日界线国家被撕成两半
    ref_lng = city_list[0]["lng"]

    # 先算 bbox（国土 + 城市；城市可能在境外一点点，取并集）
    # bbox 只取「主体」：按面积覆盖 97% 的多边形部分算，避免新西兰被
    # Kermadec、Campbell 这类离岛（−8.5°…−52.6°）拉到 1:2.2 的细长条。
    # 无边界版（中国）更彻底：直接按**城市点**取景——那里没有任何地理轮廓要交代，
    # 硬把南海诸岛（3.8°N）算进来，只会让大陆挤在图的上面三分之一。
    parts = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    parts.sort(key=lambda g: -g.area)
    total = sum(g.area for g in parts) or 1.0
    keep, acc = [], 0.0
    for g in parts:
        keep.append(g)
        acc += g.area
        if acc / total >= 0.97:
            break
    core = unary_union(keep)

    lngs, lats = [], []
    if slug in NO_POLITICAL_BORDER:
        core = None
    else:
        for ring in rings_of(core):
            for lng, lat in ring:
                lngs.append(unwrap(lng, ref_lng))
                lats.append(lat)
    for c in city_list:
        lngs.append(unwrap(c["lng"], ref_lng))
        lats.append(c["lat"])

    lng0, lng1 = min(lngs), max(lngs)
    lat0_raw, lat1_raw = min(lats), max(lats)

    # 墨卡托：高纬经度按纬度自然拉宽，俄罗斯/加拿大的比例才像人眼熟悉的地图。
    # 等积圆柱（y=sin）会把 60°N 的横向压掉一半，俄罗斯变成一条宽扁的带子。
    def merc(lat):
        lat = max(-84.0, min(84.0, lat))
        return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))

    x_range = max(1e-6, math.radians(lng1 - lng0))
    y_range = max(1e-6, merc(lat1_raw) - merc(lat0_raw))

    scale = (W - 2 * PAD) / x_range
    H = round(y_range * scale + 2 * PAD)

    def proj_point(lat, lng):
        u = math.radians(unwrap(lng, ref_lng) - lng0)
        v = merc(lat) - merc(lat0_raw)
        return (PAD + u * scale, H - PAD - v * scale)

    def path_of(geometry, simplify=True):
        g = geometry.simplify(SIMPLIFY, preserve_topology=True) if simplify else geometry
        parts = []
        for ring in rings_of(g):
            pts = [proj_point(lat, lng) for lng, lat in ring]
            if len(pts) < 3:
                continue
            d = "M" + "L".join(fmt(x) + " " + fmt(y) for x, y in pts) + "Z"
            parts.append(d)
        return "".join(parts)

    def line_path(geometry, simplify=True):
        g = geometry.simplify(SIMPLIFY, preserve_topology=True) if simplify else geometry
        parts = []
        for ln in lines_of(g):
            pts = [proj_point(lat, lng) for lng, lat in ln]
            if len(pts) < 2:
                continue
            parts.append("M" + "L".join(fmt(x) + " " + fmt(y) for x, y in pts))
        return "".join(parts)

    borderless = slug in NO_POLITICAL_BORDER
    pieces = []
    pieces.append(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
        f'role="img" aria-labelledby="t d"><title id="t">{slug} map</title>'
        f'<desc id="d">Cities and time zones</desc>'
    )

    if borderless:
        # 无边界版（中国）：经纬网 + 时区刻度 + 城市点，不画任何多边形。
        # 曾经试过把时区多边形铺满整幅当色带——它的轮廓是「海域+陆地的行政带」，
        # 看起来和国界没区别，等于换个方式发布了边界图，反而更糟。
        for lat in range(-60, 81, 15):
            if lat0_raw <= lat <= lat1_raw:
                y = proj_point(lat, lng0)[1]
                pieces.append(
                    f'<line x1="0" y1="{fmt(y)}" x2="{W}" y2="{fmt(y)}" '
                    f'stroke="#b9d6e3" stroke-opacity="0.26" stroke-width="0.75"/>'
                )
        for lng in range(-180, 181, 15):
            u = unwrap(lng, ref_lng)
            if lng0 <= u <= lng1:
                x = PAD + (u - lng0) * scale
                pieces.append(
                    f'<line x1="{fmt(x)}" y1="0" x2="{fmt(x)}" y2="{H}" '
                    f'stroke="#b9d6e3" stroke-opacity="0.30" stroke-width="0.75" stroke-dasharray="4 5"/>'
                )
                offset = int(round(lng / 15))
                tag = f"UTC{offset:+d}"
                pieces.append(
                    f'<text x="{fmt(x + 4)}" y="18" font-family="ui-monospace, SFMono-Regular, monospace" '
                    f'font-size="12" fill="#9dc4d4">{tag}</text>'
                )
    else:
        pieces.append(f'<path d="{path_of(geom)}" fill="#2ee6c5" fill-opacity="0.07"/>')
        pieces.append(f'<defs><clipPath id="land"><path d="{path_of(geom)}"/></clipPath></defs>')
        pieces.append('<g clip-path="url(#land)">')
        # 时区色带（裁剪在国土内）：一眼看出「这个国家横跨几种时间」
        for zone_hours, tz_geom in tz_shapes:
            inter = tz_geom.intersection(geom)
            if inter.is_empty:
                continue
            d = path_of(inter)
            if not d:
                continue
            pieces.append(f'<path d="{d}" fill="{tz_color(zone_hours)}" fill-opacity="0.24"/>')
        pieces.append('</g>')
        # 时区分界：虚线，说明「这里换了个钟点」
        for zone_hours, tz_geom in tz_shapes:
            d = line_path(tz_geom.boundary.intersection(geom))
            if d:
                pieces.append(
                    f'<path d="{d}" fill="none" stroke="{tz_color(zone_hours)}" stroke-opacity="0.62" '
                    f'stroke-width="1.1" stroke-dasharray="5 4"/>'
                )
        # 一级行政区界线
        adm = admin1_by_iso.get(iso)
        if adm is not None and not adm.is_empty:
            d = line_path(adm.intersection(geom.buffer(0.05)))
            if d:
                pieces.append(
                    f'<path d="{d}" fill="none" stroke="#e2f0ff" stroke-opacity="0.22" stroke-width="0.55"/>'
                )
        # 国界
        pieces.append(
            f'<path d="{path_of(geom)}" fill="none" stroke="#e8f6ff" stroke-opacity="0.6" stroke-width="1.15"/>'
        )

    # 城市点 + 城市名
    labels = []
    if borderless:
        # 无边界版没有国土形状，靠密度自己"长"出轮廓：每个点先铺一层很淡的光晕，
        # 密集的城市群（华北、长三角、珠三角）自然连成光带——像夜间灯光图。
        # 光晕纯装饰，不含任何地理边界信息。
        for c in city_list:
            x, y = proj_point(c["lat"], c["lng"])
            if not (0 <= x <= W and 0 <= y <= H):
                continue
            rr = 9.0 if c["pop"] >= 2_000_000 else 6.0
            pieces.append(
                f'<circle cx="{fmt(x)}" cy="{fmt(y)}" r="{rr}" fill="#ffd27a" fill-opacity="0.10"/>'
            )
    # 点按人口升序画（小城在下、大城压在上面），名字另按人口**降序**取 top N。
    # 曾经两件事共用一个循环：升序的 idx<12 取到的是「最小的 12 座城」，
    # 于是每张图上标的全是没人认识的小地名，北京上海一个没有。
    for c in sorted(city_list, key=lambda c: c["pop"]):
        x, y = proj_point(c["lat"], c["lng"])
        if not (0 <= x <= W and 0 <= y <= H):
            continue
        r = 2.8 if c["pop"] >= 2_000_000 else 2.1
        pieces.append(
            f'<circle cx="{fmt(x)}" cy="{fmt(y)}" r="{r}" fill="#ffe4ac" '
            f'stroke="#060a12" stroke-opacity="0.8" stroke-width="0.8"/>'
        )
    # 名字按人口降序贪心占位：撞了就跳过（俄罗斯的 12 个大城全挤在欧洲部分，
    # 不避让会叠成一团黑字，比不标还难读）
    placed = []
    for c in sorted(city_list, key=lambda c: -c["pop"]):
        if len(labels) >= LABEL_TOP:
            break
        x, y = proj_point(c["lat"], c["lng"])
        if not (0 <= x <= W and 0 <= y <= H):
            continue
        name = (c["zh"] or c["name"]) if lang == "zh" else c["name"]
        w = sum(11.0 if ord(ch) > 0x2E80 else 6.2 for ch in name)
        box = (x + 4, y - 7, x + 4 + w, y + 7)
        if any(box[0] < q[2] and box[2] > q[0] and box[1] < q[3] and box[3] > q[1] for q in placed):
            continue
        placed.append(box)
        labels.append((x, y, c))
    for x, y, c in labels:
        # 中文页优先中文名（缺了退回英文），英文页一律英文名——
        # 两种语言各出一张 SVG，而不是让英文页显示「棉兰」「雅加达」
        name = (c["zh"] or c["name"]) if lang == "zh" else c["name"]
        name = name.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        # 描边与填充分两个 text：paint-order 在部分渲染器（含图床/邮件）不生效，
        # 那样描边会盖住字身，11px 的字直接糊成一团黑
        pieces.append(
            f'<text x="{fmt(x + 5)}" y="{fmt(y + 3.6)}" font-family="ui-sans-serif, system-ui, sans-serif" '
            f'font-size="11.5" font-weight="600" fill="none" stroke="#060a12" stroke-opacity="0.9" '
            f'stroke-width="2.4" stroke-linejoin="round">{name}</text>'
        )
        pieces.append(
            f'<text x="{fmt(x + 5)}" y="{fmt(y + 3.6)}" font-family="ui-sans-serif, system-ui, sans-serif" '
            f'font-size="11.5" font-weight="600" fill="#fff4de">{name}</text>'
        )

    pieces.append("</svg>")
    return "".join(pieces), H, len(city_list)


def main():
    if not COUNTRIES_GEO.exists() or not ADMIN1_GEO.exists() or not TZ_GEO.exists():
        sys.exit("缺少 Natural Earth 数据，见文件头的 curl 命令")

    countries = json.loads(COUNTRIES_GEO.read_text(encoding="utf-8"))
    by_iso = {}
    a3_to_iso = {}
    for f in countries["features"]:
        p = f["properties"]
        iso = p.get("ISO_A2") or p.get("ISO_A2_EH")
        a3 = p.get("ADM0_A3")
        if not iso or iso in ("-99", ""):
            continue
        by_iso.setdefault(iso, []).append({"geometry": shape(f["geometry"])})
        if a3:
            a3_to_iso[a3] = iso

    admin1 = json.loads(ADMIN1_GEO.read_text(encoding="utf-8"))
    adm_by_iso = {}
    for f in admin1["features"]:
        iso = a3_to_iso.get(f["properties"].get("ADM0_A3"))
        if not iso:
            continue
        g = shape(f["geometry"])
        adm_by_iso[iso] = g if iso not in adm_by_iso else unary_union([adm_by_iso[iso], g])

    tz = json.loads(TZ_GEO.read_text(encoding="utf-8"))
    tz_shapes = []
    for f in tz["features"]:
        zone = f["properties"].get("zone")
        if zone is None:
            continue
        try:
            tz_shapes.append((float(zone), shape(f["geometry"])))
        except (TypeError, ValueError):
            continue

    cities = load_cities()
    slugs = slug_iso_map()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    written = []
    manifest = {}
    for slug, iso in sorted(slugs.items()):
        for lang in ("zh", "en"):
            res = build_slug(slug, iso, by_iso, adm_by_iso, tz_shapes, cities, lang)
            if not res:
                break
            svg, height, n = res
            suffix = "" if lang == "zh" else ".en"
            path = OUT_DIR / f"{slug}{suffix}.svg"
            path.write_text(svg, encoding="utf-8")
            if lang == "zh":
                written.append((slug, iso, len(svg) // 1024, height, n))
        if not res:
            continue
        manifest[slug] = {
            "width": W,
            "height": height,
            "cities": n,
            "borderless": slug in NO_POLITICAL_BORDER,
        }

    # 版面需要真实宽高（否则 img 无尺寸 → 加载时整页跳一下）
    manifest_path = ROOT / "apps/site/src/lib/country-maps.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    for slug, iso, kb, h, n in written:
        print(f"{slug:16s} {iso}  {kb:4d} KB  {W}x{h}  {n} 座城市")
    print(f"共 {len(written)} 张 → {manifest_path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()

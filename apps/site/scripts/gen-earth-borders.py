#!/usr/bin/env python3
"""
生成地球边界纹理 `apps/site/public/earth-borders.png`（RGB，4096×2048）。

三个通道各存一种边界，shader 采样后按缩放级别选择性显示：
  R = 国界（细线）
  G = 洲界（较粗，只保留陆地内部的洲际分界，不沿海岸线）
  B = 时区界（细线，只保留陆地内部）

为什么烘焙进纹理而不是运行时画矢量：
- 构建期一次性任务，运行时零开销（shader 多一次采样）
- 与海陆掩码共用同一套等距圆柱投影，UV 完全对齐

数据源：
  ne_50m_admin_0_boundary_lines_land.geojson  国界线（公有领域）
  ne_50m_admin_0_countries.geojson            国家多边形（CONTINENT 字段）
  ne_10m_time_zones.geojson                   时区多边形
  /tmp/cn-prov.json                           中国省级行政区划（中国官方口径）

## 中国的国界必须换成官方口径

Natural Earth 的国界是 de facto 口径：藏南被划在印度一侧、阿克赛钦的归属
也与中国主张不一致。球面上照抄这份数据，等于在国际访问者面前替别人画
我们的国界。所以这里做一次替换：

  1. 用中国官方数据的国土多边形做掩码，把 Natural Earth 画在中国主张领土
     **以内**的边界线全部删掉（藏南那段麦克马洪线就在其中）；
  2. 用中国官方数据的国界补画：只保留落在 Natural Earth 边界走廊内（1.2°）
     的段，这样海岸线不会被重复描一遍；
  3. 九段线一并画进 R 通道。

用法：
    python3 apps/site/scripts/gen-earth-borders.py \\
      /tmp/ne_50m_admin_0_boundary_lines_land.geojson \\
      /tmp/ne_50m_admin_0_countries.geojson \\
      /tmp/ne_10m_time_zones.geojson \\
      apps/site/public/earth-borders.png

输出约定（改这里必须同步改 globe.ts）：R=国界 G=洲界 B=时区界，白=有线。
"""

import json
import sys

from PIL import Image, ImageDraw
from shapely.geometry import shape
from shapely.ops import unary_union

# 4096×2048：主页大球支持滚轮放大到 camZ=1.55（近 2.1×），2048 的 2px 线
# 在那个倍率下会被线性插值糊成宽带。翻倍分辨率 + 翻倍线宽 = 相对粗细不变、
# 放大后仍锐利。纹理体积约 120KB（gzip 后更小），首屏代价可忽略。
W, H = 4096, 2048


def load(path):
    with open(path) as fh:
        return json.load(fh)


def xy(lon, lat):
    """等距圆柱投影：经纬度 → 纹理像素（与 earth-mask 同一约定）"""
    return ((lon + 180.0) / 360.0 * W, (90.0 - lat) / 180.0 * H)


def coords_of(geom):
    """递归取出几何对象里所有线段的经纬度坐标序列"""
    gt = geom.geom_type
    if gt == "LineString":
        yield list(geom.coords)
    elif gt == "MultiLineString":
        for line in geom.geoms:
            yield list(line.coords)
    elif gt == "Polygon":
        yield list(geom.exterior.coords)
    elif gt == "MultiPolygon":
        for poly in geom.geoms:
            yield list(poly.exterior.coords)
    elif gt == "LinearRing":
        yield list(geom.coords)


def paint(layer, geoms, width, value=255):
    """把一组 shapely 几何画进单通道图层（ImageDraw 跨 180° 经线自然断开）"""
    draw = ImageDraw.Draw(layer)
    for geom in geoms:
        for coords in coords_of(geom):
            if len(coords) < 2:
                continue
            pts = [xy(lon, lat) for lon, lat, *_ in coords]
            draw.line(pts, fill=value, width=width, joint="curve")
    return layer


CN_GEO = "/tmp/cn-prov.json"


def cn_geometry():
    """中国官方口径的国土并集 + 九段线（DataV 100000_full.json）"""
    data = load(CN_GEO)
    provinces, dashes = [], None
    for f in data["features"]:
        if f["properties"].get("adcode") == "100000_JD":
            dashes = shape(f["geometry"]).buffer(0)
        else:
            g = shape(f["geometry"]).buffer(0)
            if not g.is_empty:
                provinces.append(g)
    return unary_union(provinces), dashes


def main():
    borders_src, countries_src, tz_src, dst = sys.argv[1:5]

    countries = load(countries_src)["features"]
    land = unary_union([shape(f["geometry"]) for f in countries])
    # 内缩 0.15°：把海岸线从「洲界/时区界」里剔掉，只留陆地内部的分界线。
    # 不内缩的话洲界会沿着海岸线描一圈，和已有的 shore 青色描边打架。
    inner = land.buffer(-0.15)

    # ── R 通道：国界 ──────────────────────────────────────
    border_lines = load(borders_src)["features"]
    ne_borders = unary_union([shape(f["geometry"]) for f in border_lines])

    # 中国：删掉外来的线，补上官方口径的线（见文件头说明）
    cn_land, cn_dashes = cn_geometry()
    ne_borders = ne_borders.difference(cn_land)
    # 官方国界里只取「陆地国界」段：贴着 Natural Earth 已有边界走廊的才算数，
    # 否则会把整条海岸线也描一遍，和底图的海岸线错开半个像素、变成双线。
    cn_border = cn_land.boundary.intersection(ne_borders.buffer(1.2))
    r = paint(Image.new("L", (W, H), 0), [ne_borders, cn_border], 4)
    if cn_dashes is not None and not cn_dashes.is_empty:
        # 九段线：细长面取中轴（与 country-maps 同一处理），画进国界通道
        for poly in cn_dashes.geoms:
            pts = list(poly.exterior.coords)
            best, best_d = None, -1.0
            for i in range(len(pts)):
                for j in range(i + 1, len(pts)):
                    d = (pts[i][0] - pts[j][0]) ** 2 + (pts[i][1] - pts[j][1]) ** 2
                    if d > best_d:
                        best_d, best = d, (pts[i], pts[j])
            if best:
                ImageDraw.Draw(r).line(
                    [xy(*best[0]), xy(*best[1])], fill=255, width=4
                )

    # ── G 通道：洲界（同洲合并 → 取环 → 裁到陆地内部） ──────
    by_continent = {}
    for f in countries:
        cont = f["properties"].get("CONTINENT")
        if not cont:
            continue
        by_continent.setdefault(cont, []).append(shape(f["geometry"]))
    cont_lines = []
    for cont, geoms in by_continent.items():
        merged = unary_union(geoms)
        if merged.is_empty:
            continue
        cont_lines.append(merged.boundary.intersection(inner))
    g = paint(Image.new("L", (W, H), 0), cont_lines, 6)

    # ── B 通道：时区界（多边形环 → 裁到陆地内部） ──────────
    tz_geoms = [shape(f["geometry"]) for f in load(tz_src)["features"]]
    tz_lines = [geom.boundary.intersection(inner) for geom in tz_geoms]
    b = paint(Image.new("L", (W, H), 0), tz_lines, 4)

    out = Image.merge("RGB", (r, g, b))
    out.save(dst, optimize=True)
    print(f"{dst}: {W}x{H} 国界/洲界/时区界三通道，{len(border_lines)} 国界线 / {len(by_continent)} 洲 / {len(tz_geoms)} 时区")


if __name__ == "__main__":
    main()

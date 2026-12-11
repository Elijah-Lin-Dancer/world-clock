#!/usr/bin/env python3
"""
生成地球「城市层」纹理 `apps/site/public/earth-cities.png`（单通道 L，4096×2048）。

它解决用户反馈的「球上缺城市这一层划分」：在国界/洲界/时区界之外，
把主要城市的**建成区轮廓**作为独立图层画在球面上，近景显现、远景隐藏，
让城市不只是一个孤立的点，而有真实的「面」的层级。

数据源（Natural Earth，公有领域）：
  ne_50m_urban_areas.geojson —— 2143 个城市建成区多边形，带 scalerank/area_sqkm。
  只取 rank ≤ RANK_MAX 的主要城市，避免密集区（欧洲/华东）糊成一片。

通道约定（改这里必须同步改 globe.ts）：白=城市建成区，黑=非城市。
与 earth-mask / earth-borders 共用同一套等距圆柱投影，UV 完全对齐。

用法：
    python3 apps/site/scripts/gen-earth-cities.py /tmp/ne_50m_urban_areas.geojson \\
      apps/site/public/earth-cities.png
"""

import json
import sys

from PIL import Image, ImageDraw
from shapely.geometry import shape

W, H = 4096, 2048
RANK_MAX = 4          # 只画 scalerank ≤ 4 的主要城市（1 最大）
FILL = 82             # 建成区内部：淡青填充（不盖住底图；46 在默认视角几乎看不见，提到 82）
EDGE = 245            # 建成区边缘：亮轮廓（默认视角下城市只有几像素，边缘要够亮才认得出）


def xy(lon, lat):
    return ((lon + 180.0) / 360.0 * W, (90.0 - lat) / 180.0 * H)


def poly_rings(geom):
    gt = geom.geom_type
    if gt == "Polygon":
        yield list(geom.exterior.coords)
    elif gt == "MultiPolygon":
        for poly in geom.geoms:
            yield list(poly.exterior.coords)


def main():
    src, dst = sys.argv[1:3]
    feats = json.load(open(src))["features"]
    kept = [f for f in feats if (f["properties"].get("scalerank") or 99) <= RANK_MAX]

    layer = Image.new("L", (W, H), 0)
    draw = ImageDraw.Draw(layer)
    for f in kept:
        for ring in poly_rings(shape(f["geometry"])):
            if len(ring) < 3:
                continue
            pts = [xy(lon, lat) for lon, lat, *_ in ring]
            # 边缘先画亮线，再画淡填充（填充覆盖内部、保留边缘）
            draw.polygon(pts, fill=FILL)
            draw.line(pts + [pts[0]], fill=EDGE, width=4, joint="curve")

    layer.save(dst, optimize=True)
    print(f"{dst}: {W}x{H} 城市建成区，{len(kept)}/{len(feats)} 个城市 (rank≤{RANK_MAX})")


if __name__ == "__main__":
    main()

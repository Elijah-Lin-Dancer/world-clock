#!/usr/bin/env python3
"""
生成地球「城市层」纹理 `apps/site/public/earth-cities.png`（单通道 L，4096×2048）。

它解决用户反馈的「球上缺城市这一层划分」：在国界/洲界/时区界之外，
把主要城市的**建成区**作为独立图层画在球面上，近景显现、远景隐藏，
让城市不只是一个孤立的点，而有真实的「面」的层级。

数据源（Natural Earth，公有领域）：
  ne_50m_urban_areas.geojson —— 2143 个城市建成区多边形，带 scalerank/area_sqkm。
  只取 rank ≤ RANK_MAX 的主要城市，避免密集区（欧洲/华东）糊成一片。

为什么还要画「光斑」：4096 宽的纹理跨 360°，赤道上 1 度只有 11 像素，
一座 1000km² 的城市多边形在这里只有 3×3 像素——整个被轮廓线吃掉，
球面上等于不存在（连做三版都「看不见」就是这个原因）。所以每个城市再按
面积画一层径向衰减的光斑（核心亮、边缘归零），缩到屏幕上仍有 3–5px，
密集区（西欧、东亚、印度）自然连成城市带——这才是用户说的「城市这一层」。

通道约定（改这里必须同步改 globe.ts）：白=城市建成区，黑=非城市。
与 earth-mask / earth-borders 共用同一套等距圆柱投影，UV 完全对齐。

用法：
    python3 apps/site/scripts/gen-earth-cities.py /tmp/ne_50m_urban_areas.geojson \\
      apps/site/public/earth-cities.png
"""

import json
import math
import sys

import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import shape

W, H = 4096, 2048
RANK_MAX = 4          # 只画 scalerank ≤ 4 的主要城市（1 最大）
FILL = 96             # 建成区内部：淡青填充（不盖住底图）
EDGE = 245            # 建成区边缘：亮轮廓（默认视角下城市只有几像素，边缘要够亮才认得出）
GLOW = 225            # 光斑核心亮度（径向衰减到 0）
R_MIN, R_MAX = 4.0, 12.0   # 光斑半径（纹理像素）：太小屏幕上是亚像素，太大整球发雾


def xy(lon, lat):
    return ((lon + 180.0) / 360.0 * W, (90.0 - lat) / 180.0 * H)


def poly_rings(geom):
    gt = geom.geom_type
    if gt == "Polygon":
        yield list(geom.exterior.coords)
    elif gt == "MultiPolygon":
        for poly in geom.geoms:
            yield list(poly.exterior.coords)


def glow_radius(props):
    """面积 → 光斑半径。100km²≈6.8px，1000km²≈12.9px，3000km² 封顶 12px。

    半径刻意夸大（12px ≈ 1.05° ≈ 117km）：城市层是「分布示意」不是测绘，
    真实比例下屏幕上不到一个像素，等于没画。
    """
    area = props.get("area_sqkm") or 0
    return min(R_MAX, max(R_MIN, 4.0 + math.sqrt(area) * 0.28))


def stamp_glow(buf, cx, cy, r):
    """把一座城市的高斯光斑 max 合成进浮点缓冲。

    早先用同心圆一层层画，远景缩到几个像素时能看到一圈圈台阶，像气泡；
    这里直接算距离场 `exp(-(1.7d)²)·(1-d⁴)`，边缘平滑归零，没有硬边。
    """
    x0 = max(0, int(math.floor(cx - r)))
    x1 = min(W, int(math.ceil(cx + r)) + 1)
    y0 = max(0, int(math.floor(cy - r)))
    y1 = min(H, int(math.ceil(cy + r)) + 1)
    if x0 >= x1 or y0 >= y1:
        return
    ys, xs = np.ogrid[y0:y1, x0:x1]
    d = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2) / r
    v = np.where(d <= 1.0, GLOW * np.exp(-((1.7 * d) ** 2)) * (1.0 - d ** 4), 0.0)
    region = buf[y0:y1, x0:x1]
    np.maximum(region, v, out=region)


def main():
    src, dst = sys.argv[1:3]
    feats = json.load(open(src))["features"]
    kept = [f for f in feats if (f["properties"].get("scalerank") or 99) <= RANK_MAX]

    # ① 城市聚落光斑（浮点缓冲，取 max 而不是相加：相邻城市不会叠加过曝）
    buf = np.zeros((H, W), dtype=np.float32)
    for f in kept:
        geom = shape(f["geometry"])
        c = geom.centroid
        cx, cy = xy(c.x, c.y)
        stamp_glow(buf, cx, cy, glow_radius(f["properties"]))

    layer = Image.fromarray(np.clip(buf, 0, 255).astype(np.uint8), mode="L")
    draw = ImageDraw.Draw(layer)

    # ② 建成区轮廓压在最上层：近看有真实形状，远看是光斑里的一点亮芯
    for f in kept:
        for ring in poly_rings(shape(f["geometry"])):
            if len(ring) < 3:
                continue
            pts = [xy(lon, lat) for lon, lat, *_ in ring]
            draw.polygon(pts, fill=FILL)
            draw.line(pts + [pts[0]], fill=EDGE, width=3, joint="curve")

    layer.save(dst, optimize=True)
    print(f"{dst}: {W}x{H} 城市建成区（光斑+轮廓），{len(kept)}/{len(feats)} 个城市 (rank≤{RANK_MAX})")


if __name__ == "__main__":
    main()

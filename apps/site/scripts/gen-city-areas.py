#!/usr/bin/env python3
"""
生成球面「城市区域」矢量数据 `apps/site/public/city-areas.bin`。

问题（用户第 8 条反馈）：此前的城市层只有一张 4096×2048 的贴图，1 度经度
只有 11 像素，一座 1000 km² 的城市多边形在纹理里只有 3×3 像素，再经
GPU 双线性采样后必然糊成一团光斑——用户看到的就是「一团团黄雾」，
而不是「城市的区域划分」。

贴图分辨率这条路走不通：要让 3000 km² 的城市在近景有清晰边界，
纹理得 32768 宽（128 MB），超出 WebGL 上限。所以改成**矢量**：
把建成区多边形交给 canvas 2D 逐帧投影，屏幕像素级清晰，缩放不糊。

数据源：Natural Earth `ne_50m_urban_areas.geojson`（公有领域）。
2143 个建成区多边形，平均 17 点——总量只有 3.6 万点，逐帧投影完全够用。

格式（小端）：
    uint32  count                      多边形数
    uint16  nLevels                    分级数（按 scalerank，1 最大）
    uint16  levelStart[nLevels + 1]    每级在数组中的起止索引
    每个多边形：uint16 n, int16 x[n], int16 y[n]   （x=lng×100, y=lat×100）

坐标量化到 0.01°（≈1.1 km）：城市多边形本身的精度远低于此，
再细只是白占体积。Int16 存 ±18000/±9000 绰绰有余。

用法：
    python3 apps/site/scripts/gen-city-areas.py /tmp/ne_50m_urban_areas.geojson \\
      apps/site/public/city-areas.bin
"""

import json
import struct
import sys

from shapely.geometry import Polygon, shape

# 分级：scalerank 越小城市越大。前端按缩放级别逐级显示，
# 远景只画 181 座特大城市的区域，近景才铺满 2143 座。
LEVELS = (2, 3, 4, 5, 6)
# 面积下限（km²）：小于 20 km² 的建成区在球面上不足 1 像素，
# 留着只会让数据变大、画面变脏。
MIN_AREA = 20.0
SIMPLIFY = 0.02  # 度，约 2.2 km
# 向外膨胀（度）。近景下球面 1° ≈ 15px，一座 500 km² 的城市只有 3×4 像素，
# 描边一圈就把它吃掉了——用户看到的仍是「小点」。膨胀 0.09°（≈10 km）
# 让中小城市有 6–8 像素的可辨尺寸，同时保持原有形状：
# 长三角、珠三角、鲁尔区这些城市群会自然连成片，正是「城市区域」的读法。
GROW = 0.09


def rings_of(geom):
    polys = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    for poly in polys:
        if not isinstance(poly, Polygon):
            continue
        yield list(poly.exterior.coords)


def main():
    src, dst = sys.argv[1:3]
    feats = json.load(open(src, encoding="utf-8"))["features"]

    by_level: dict[int, list[list[tuple[int, int]]]] = {lv: [] for lv in LEVELS}
    dropped = 0
    for f in feats:
        props = f["properties"]
        rank = props.get("scalerank") or 99
        if rank not in by_level:
            continue
        if (props.get("area_sqkm") or 0) < MIN_AREA:
            dropped += 1
            continue
        geom = shape(f["geometry"]).buffer(0)
        if geom.is_empty:
            continue
        geom = geom.buffer(GROW, resolution=2).simplify(SIMPLIFY, preserve_topology=True)
        if geom.is_empty:
            continue
        for ring in rings_of(geom):
            pts = []
            for lon, lat, *_ in ring:
                x = int(round(lon * 100))
                y = int(round(lat * 100))
                # 相邻重复点去掉（简化后常见），每点省 4 字节
                if pts and pts[-1] == (x, y):
                    continue
                pts.append((x, y))
            if len(pts) >= 3:
                by_level[rank].append(pts)

    body = bytearray()
    starts = []
    total = 0
    for lv in LEVELS:
        starts.append(total)
        for pts in by_level[lv]:
            body += struct.pack("<H", len(pts))
            for x, y in pts:
                body += struct.pack("<hh", x, y)
            total += 1
    starts.append(total)

    header = struct.pack("<IH", total, len(LEVELS)) + struct.pack("<" + "H" * len(starts), *starts)
    with open(dst, "wb") as fh:
        fh.write(header)
        fh.write(body)

    pts_total = sum(len(p) for lv in LEVELS for p in by_level[lv])
    per_level = ", ".join(f"rank{lv}={len(by_level[lv])}" for lv in LEVELS)
    print(
        f"{dst}: {total} 个建成区 / {pts_total} 点 / {len(header) + len(body)} 字节"
        f"（{per_level}，丢弃 {dropped} 个 <{MIN_AREA}km²）"
    )


if __name__ == "__main__":
    main()

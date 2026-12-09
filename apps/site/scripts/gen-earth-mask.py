#!/usr/bin/env python3
"""
生成地球陆地掩码 `apps/site/public/earth-mask.png`。

## 为什么是 Python 而不是 Node

point-in-polygon 对 1024×512 = 52 万个格子逐个判断，等价于对着 1420 个多边形
做 52 万次射线测试。Node 里没有能直接吃的几何库，而 shapely 的 `contains_xy`
是 C 实现的向量化版本，全量跑完 0.3 秒。构建期一次性任务，不值得为它引一堆 npm 依赖。

## 为什么是 1-bit

- 8.5 KB（1024×512），是灰度版的 1/6，可以直接进产物
- shader 里用 `LINEAR` 过滤采样，1-bit 的边缘会插值成 0→1 的渐变，
  正好被 `shore` 那一行捡去做海岸线描边，一举两得
- 精度：球在 465px 时装 1024 个纹素 = 每纹素 1.4 屏幕像素，再高没意义

## 用法

    cd /tmp && curl -sSLo ne50.geojson \\
      https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_50m_land.geojson
    python3 apps/site/scripts/gen-earth-mask.py /tmp/ne50.geojson apps/site/public/earth-mask.png

数据源：Natural Earth 1:50m land（公有领域）。用 50m 而不是 110m：
110m 在 1024 宽度下海岸线会简化到认不出印尼群岛。

**输出约定（改这里必须同步改 globe.ts）**：陆地 = 白 255，海洋 = 黑 0。
"""

import sys
import numpy as np
from PIL import Image
from shapely import contains_xy
from shapely.geometry import shape
from shapely.ops import unary_union
import json

W, H = 1024, 512


def main() -> None:
    src = sys.argv[1] if len(sys.argv) > 1 else "/tmp/ne50.geojson"
    dst = sys.argv[2] if len(sys.argv) > 2 else "apps/site/public/earth-mask.png"

    with open(src) as fh:
        gj = json.load(fh)

    land = unary_union([shape(f["geometry"]) for f in gj["features"]])

    # 等距圆柱投影：像素中心采样
    xs = -180 + (np.arange(W) + 0.5) * (360 / W)
    ys = 90 - (np.arange(H) + 0.5) * (180 / H)
    X, Y = np.meshgrid(xs, ys)

    inside = contains_xy(land, X, Y)

    # 陆地白、海洋黑。写反了地球会变成「海洋凸起、大陆凹陷」，
    # 而且因为海的形状也是「像大陆的」，肉眼极难发现——这个坑踩过一次。
    img = Image.fromarray(np.where(inside, 255, 0).astype(np.uint8), "L").convert("1")
    img.save(dst, optimize=True)

    n_land = int(inside.sum())
    print(f"{dst}: {W}x{H}, land {n_land / (W * H) * 100:.1f}%")


if __name__ == "__main__":
    main()

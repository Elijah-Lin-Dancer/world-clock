#!/usr/bin/env python3
"""把抓来的城市地标照裁成信息卡横幅与城市页高清横幅，同时生成前端索引。

为什么单独一步
--------------
抓来的原图尺寸/构图都不一致（有的 4:3、有的 3:2，主体偏上或偏下）。信息卡
与城市页横幅都是 16:9，如果直接 `<img>` 拉伸会变形、用 `object-fit: cover` 又
可能把地标裁掉。所以离线统一处理：裁 16:9 → 分别缩到 640 / 1200 宽 → WebP。

三档宽度的依据
--------------
- 信息卡宽约 340 CSS px，2× 屏需要 680，640 够用，单张约 30–50KB。
- 城市页横幅在桌面约 702 CSS px，2× 屏需要约 1,404；1200 是在体积与
  清晰度之间取的实用值。手机固定用 640，桌面 1× 用 900，DPR 2 才下 1200。

产物
----
    apps/site/public/city-photos/<slug>.webp          640×360，信息卡
    apps/site/public/city-photos-900/<slug>.webp      900×506，桌面 1× 城市页
    apps/site/public/city-photos-1200/<slug>.webp     1200×675，桌面城市页
    apps/site/src/lib/city-photos.ts                  前端索引（哪些城市有图 + 署名信息）

索引必须是静态文件而不是运行时 fetch：信息卡是点开才渲染的，运行时再请求清单
会多一次往返，而且失败时无法区分「这个城市没图」和「网络挂了」。
"""

from __future__ import annotations

import json
import os
import sys

from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.normpath(os.path.join(HERE, ".."))
# 原图与 manifest 在 .cache（大、不入库），成品 WebP 在 public（随站发布）
SRC_DIR = os.path.join(HERE, ".cache", "city-photos")
OUT_DIR = os.path.join(SITE, "public", "city-photos")
MID_DIR = os.path.join(SITE, "public", "city-photos-900")
HERO_DIR = os.path.join(SITE, "public", "city-photos-1200")
INDEX_TS = os.path.join(SITE, "src", "lib", "city-photos.ts")

CARD_W, CARD_H = 640, 360  # 16:9，信息卡
MID_W, MID_H = 900, 506  # 16:9，桌面 1× 城市页
HERO_W, HERO_H = 1200, 675  # 16:9，桌面城市页
ASPECT = CARD_W / CARD_H


def crop_banner(im: Image.Image) -> Image.Image:
    """按「画面信息量」定位主体后裁成 16:9。

    为什么不能简单居中/偏上裁
    --------------------------
    这批照片构图差异极大：天际线照的城市挤在画面下方 40%，塔类地标（埃菲尔、
    新哥特尖顶）顶在上方，航拍则均匀分布。固定 `top = 0.38h` 会把天际线整条裁掉、
    只剩天空——第一版就是这么错的，20 张里 10 张变成「蓝天」。

    做法：缩到小图后算灰度梯度（边缘能量），用一个 16:9 滑窗扫过，取窗口内能量
    最大的位置。城市/建筑/塔尖都是高频区域，天空和纯色墙面能量低，所以这个
    准则天然把主体留在框里。只做平移，不缩放，结果可预期。
    """
    import numpy as np

    im = ImageOps.exif_transpose(im).convert("RGB")
    w, h = im.size
    if w / h > ASPECT:
        # 太宽 → 左右裁。窗口宽度固定为 h*ASPECT
        win_w = int(round(h * ASPECT))
        win_h = h
        axis = "x"
        win = win_w
        span = w
    else:
        # 太高 → 上下裁。窗口高度固定为 w/ASPECT
        win_w = w
        win_h = int(round(w / ASPECT))
        axis = "y"
        win = win_h
        span = h

    # 小图上算能量，避免大图 numpy 开销
    small_w = 240
    small_h = max(1, int(round(h * small_w / w)))
    gray = np.asarray(im.convert("L").resize((small_w, small_h)), dtype=np.float64)

    # 能量 = 边缘梯度 + 局部方差。
    # 只用梯度不够：天上大朵云的边缘梯度也很高，会把窗口拽到天空去（第一版
    # 就是「卫城照裁成一片云」）。城市/建筑是「高频 + 高方差」——砖墙、窗格、
    # 楼群密度都不均匀；天空是「高频但低方差」——同色大面积。所以补一项局部
    # 方差，权重比梯度高，天空就压下去了。
    gy = np.abs(np.diff(gray, axis=0))
    gx = np.abs(np.diff(gray, axis=1))
    grad = np.zeros((small_h, small_w), dtype=np.float64)
    grad[:-1, :] += gy
    grad[:, :-1] += gx

    k = 9  # 局部窗口（小图像素）
    pad = k // 2
    ap = np.pad(gray, pad, mode="edge")
    ii = np.pad(ap.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    s1 = ii[k:, k:] - ii[:-k, k:] - ii[k:, :-k] + ii[:-k, :-k]
    ap2 = np.pad(gray * gray, pad, mode="edge")
    ii2 = np.pad(ap2.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    s2 = ii2[k:, k:] - ii2[:-k, k:] - ii2[k:, :-k] + ii2[:-k, :-k]
    n = float(k * k)
    local_var = np.maximum(s2 / n - (s1 / n) ** 2, 0.0)
    var_map = np.zeros((small_h, small_w), dtype=np.float64)
    hh, ww = min(small_h, local_var.shape[0]), min(small_w, local_var.shape[1])
    var_map[:hh, :ww] = np.sqrt(local_var[:hh, :ww])

    energy = grad + var_map * 1.6

    if axis == "y":
        profile = energy.sum(axis=1)          # 每行的信息量
        win_small = max(1, int(round(win * small_h / h)))
        span_small = small_h
    else:
        profile = energy.sum(axis=0)          # 每列的信息量
        win_small = max(1, int(round(win * small_w / w)))
        span_small = small_w

    # 滑窗找能量最大的起点
    cum = np.concatenate([[0.0], np.cumsum(profile)])
    best_start, best_score = 0, -1.0
    for start in range(0, max(1, span_small - win_small + 1)):
        score = cum[min(start + win_small, span_small)] - cum[start]
        if score > best_score:
            best_score, best_start = score, start

    # 把小图坐标映射回原图
    scale = (h if axis == "y" else w) / span_small
    offset = int(round(best_start * scale))
    max_offset = (h - win_h) if axis == "y" else (w - win_w)
    offset = max(0, min(offset, max_offset))

    if axis == "y":
        return im.crop((0, offset, win_w, offset + win_h))
    return im.crop((offset, 0, offset + win_w, win_h))


def ts_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")


def main() -> int:
    manifest_path = os.path.join(SRC_DIR, "manifest.json")
    if not os.path.exists(manifest_path):
        print("没有 manifest.json，先跑 fetch-city-photos.py")
        return 1
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest: dict = json.load(f)

    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(MID_DIR, exist_ok=True)
    os.makedirs(HERO_DIR, exist_ok=True)

    entries: dict[str, dict] = {}
    total = 0
    mid_total = 0
    hero_total = 0
    for slug, meta in sorted(manifest.items()):
        src = os.path.join(SRC_DIR, f"{slug}.jpg")
        if not os.path.exists(src):
            print(f"  skip {slug}（缺 jpg）")
            continue
        out = os.path.join(OUT_DIR, f"{slug}.webp")
        mid_out = os.path.join(MID_DIR, f"{slug}.webp")
        hero_out = os.path.join(HERO_DIR, f"{slug}.webp")
        try:
            banner = crop_banner(Image.open(src))
            card = banner.resize((CARD_W, CARD_H), Image.LANCZOS)
            # 信息卡也是城市页在手机上的横幅图。640 宽、质量 74 时，少数
            # 高熵照片会到 95KB 以上，移动端 LCP 被拖到 2.5s 外；逐级降质，
            # 把单张压到 84KB 以内（仍保留 640×360，不牺牲尺寸）。
            for card_quality in (74, 68, 62, 56, 50, 44):
                card.save(out, "WEBP", quality=card_quality, method=6)
                if os.path.getsize(out) <= 84_000:
                    break
            hero = banner.resize((HERO_W, HERO_H), Image.LANCZOS)
            hero.save(hero_out, "WEBP", quality=82, method=6)
            mid = hero.resize((MID_W, MID_H), Image.LANCZOS)
            mid.save(mid_out, "WEBP", quality=82, method=6)
            size = os.path.getsize(out)
            mid_size = os.path.getsize(mid_out)
            hero_size = os.path.getsize(hero_out)
            total += size
            mid_total += mid_size
            hero_total += hero_size
            entries[slug] = {
                "license": (meta.get("license") or "").strip(),
                "author": (meta.get("artist") or "").strip(),
                "source": (meta.get("source") or "").strip(),
            }
            print(
                f"  ok   {slug:16s} 640:{size // 1024:3d}KB "
                f"900:{mid_size // 1024:3d}KB 1200:{hero_size // 1024:3d}KB"
            )
        except Exception as e:  # noqa: BLE001
            print(f"  FAIL {slug:16s} {str(e)[:60]}")

    lines = [
        "/* 本文件由 apps/site/scripts/optimize-city-photos.py 生成，请勿手改。",
        " *",
        " * 记录「哪些城市有地标横幅图」以及署名信息。信息卡渲染时查这张表：",
        " * 命中才渲染 <img>，未命中走渐变占位——避免运行时空请求 404。",
        " *",
        " * 图片来自 Wikimedia Commons（公有领域 / CC 授权），署名与授权见每项。",
        " * 新增城市请改 fetch-city-photos.py 的 TARGETS 后重跑两步脚本。",
        " */",
        "",
        "export interface CityPhotoCredit {",
        "  /** 授权简称，如 CC BY-SA 4.0 / Public domain */",
        "  license: string;",
        "  /** 作者（可能含 HTML，渲染时按纯文本转义） */",
        "  author: string;",
        "  /** Commons 文件页，用作署名链接 */",
        "  source: string;",
        "}",
        "",
        "export const CITY_PHOTOS: Readonly<Record<string, CityPhotoCredit>> = {",
    ]
    for slug, info in sorted(entries.items()):
        lines.append(
            "  '{}': {{ license: '{}', author: '{}', source: '{}' }},".format(
                slug,
                ts_escape(info["license"]),
                ts_escape(info["author"]),
                ts_escape(info["source"]),
            )
        )
    lines.append("};")
    lines.append("")

    # 国家封面：该国「有照片的城市」里人口最大的那座。
    # 用途是城市页的兜底图（第 3 条反馈：不是每座城都有维基主图），
    # 页面上必须标「示意图」，不能拿别的城市的照片冒充这个城市。
    covers: dict[str, tuple[int, str]] = {}
    for slug, meta in manifest.items():
        if slug not in entries:
            continue
        cc = (meta.get("cc") or "").upper()
        pop = int(meta.get("pop") or 0)
        if not cc:
            continue
        best = covers.get(cc)
        if best is None or pop > best[0]:
            covers[cc] = (pop, slug)
    lines.append("/**")
    lines.append(" * 国家封面（cc → slug）：城市页在没有本城照片时用它兜底，图上标「示意图」。")
    lines.append(" * 生成规则：该国已有照片的城市里人口最大的一座。")
    lines.append(" */")
    lines.append("export const COUNTRY_COVERS: Readonly<Record<string, string>> = {")
    for cc, (_pop, slug) in sorted(covers.items()):
        lines.append(f"  '{cc}': '{slug}',")
    lines.append("};")
    lines.append("")
    lines.append("/** 该城市是否有可用横幅图 */")
    lines.append("export function hasCityPhoto(slug: string): boolean {")
    lines.append("  return Object.prototype.hasOwnProperty.call(CITY_PHOTOS, slug);")
    lines.append("}")
    lines.append("")

    with open(INDEX_TS, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print(
        f"\n完成 {len(entries)} 张，WebP 合计 640:{total / 1024:.0f}KB + "
        f"900:{mid_total / 1024:.0f}KB + 1200:{hero_total / 1024:.0f}KB，"
        f"索引写入 {os.path.relpath(INDEX_TS, SITE)}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

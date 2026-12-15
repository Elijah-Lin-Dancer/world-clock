#!/usr/bin/env python3
"""
生成分享卡图片（og:image）—— 1200×630，中英各一张；
会议页另有 og-meeting-{en,zh}.png，与全站卡同模板、换文案。

为什么用浏览器截图而不是 PIL 直接画：
分享卡和站点首页必须是**同一套视觉**（同一个字号阶梯、同一个薄荷绿、同一行字距）。
用 HTML + 真实 CSS 渲染，改一次模板两张图一起变；用 PIL 手摆坐标，改一次就要重调一遍。

为什么是脚本而不是构建步骤：这两张图一年也变不了一次，没必要让每次 `astro build`
都依赖一个浏览器。生成一次、提交进 `public/`，构建只管引用。

用法（仓库根目录）：
    python3 scripts/make-og.py
需要 playwright + chromium（本地与 CI 镜像里都有；系统 chromium 可用 CHROMIUM_PATH 指定）。
"""
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "apps" / "site" / "public"
PAIRS_FILE = ROOT / "apps" / "site" / "src" / "data" / "meeting-pairs.json"

# 与 global.css 的 @theme 保持一致；写死是有意的——分享卡是「品牌物料」，
# 不该跟着某次改版里的语义色微调一起漂。
VOID = "#06090f"
INK = "#e8eef7"
INK_DIM = "#8695ab"
INK_FAINT = "#6b7a92"
MINT = "#2ee6c5"
LINE = "#1b2433"

SHELL = """
<!doctype html>
<html lang="{lang}">
<head><meta charset="utf-8">
<style>
  * {{ box-sizing: border-box; margin: 0; }}
  body {{
    width: 1200px; height: 630px; overflow: hidden;
    background: {void}; color: {ink};
    font-family: "Noto Sans CJK SC", "Noto Sans", sans-serif;
    -webkit-font-smoothing: antialiased;
    position: relative; display: flex; flex-direction: column;
    justify-content: space-between; padding: 64px 72px;
  }}
  /* 两团光晕，与站点头部同款，让纯黑不死板 */
  body::before {{
    content: ""; position: absolute; inset: 0;
    background:
      radial-gradient(760px 520px at 12% -12%, rgb(46 230 197 / 0.16), transparent 62%),
      radial-gradient(620px 440px at 96% 8%, rgb(255 180 84 / 0.10), transparent 64%);
  }}
  .row {{ position: relative; display: flex; align-items: center; gap: 14px; }}
  .dot {{ width: 14px; height: 14px; border-radius: 999px; background: {mint};
         box-shadow: 0 0 26px {mint}; }}
  .brand {{ font-size: 30px; font-weight: 600; letter-spacing: .02em; }}
  .kicker {{ margin-left: auto; font-size: 19px; letter-spacing: .22em;
            text-transform: uppercase; color: {mint}; }}
  h1 {{ position: relative; margin-top: 34px; font-size: 84px; line-height: 1.08;
       font-weight: 700; letter-spacing: -0.02em; max-width: 940px; }}
  p.sub {{ position: relative; margin-top: 26px; font-size: 30px; line-height: 1.4;
          color: {ink_dim}; max-width: 860px; }}
  .footer {{ position: relative; display: flex; align-items: flex-end;
            justify-content: space-between; gap: 24px; }}
  .slot {{ display: flex; align-items: center; gap: 18px; }}
  .city {{ font-size: 25px; color: {ink_dim}; }}
  .time {{ font-size: 46px; font-weight: 600; font-variant-numeric: tabular-nums;
          letter-spacing: -0.01em; }}
  .arrow {{ font-size: 26px; color: {ink_faint}; }}
  .pill {{ border: 1px solid rgb(46 230 197 / .45); background: rgb(46 230 197 / .10);
          color: {mint}; border-radius: 999px; padding: 12px 24px;
          font-size: 23px; font-weight: 500; }}
  .meta {{ font-size: 20px; color: {ink_faint}; text-align: right; line-height: 1.5; }}
</style></head>
<body>
  <div class="row">
    <span class="dot"></span>
    <span class="brand">{brand}</span>
    <span class="kicker">{kicker}</span>
  </div>
  <div>
    <h1>{h1}</h1>
    <p class="sub">{sub}</p>
  </div>
  <div class="footer">
    <div class="slot">
      <span class="city">{city_a}</span><span class="time">{time_a}</span>
      <span class="arrow">→</span>
      <span class="city">{city_b}</span><span class="time">{time_b}</span>
    </div>
    <div class="meta">{slot}<br>{meta}</div>
  </div>
</body></html>
"""

ZH = dict(
    lang="zh",
    brand="世界时钟",
    kicker="跨时区协作",
    h1="两个城市，<br>一个能开会的时间",
    sub="找出重叠的工作时段，复制成能直接粘进聊天框的会议时间。",
    # 选迪拜而不是伦敦：迪拜不实行夏令时（UTC+4 恒定），北京也是。
    # 这一组数字因此**永远成立**——卡片是要被反复分享的资产，
    # 写一组半年后就不对的时间，等于给自己埋一个长期错误。
    city_a="北京",
    time_a="13:00",
    city_b="迪拜",
    time_b="09:00",
    slot="重叠 13:00–18:00（北京）",
    meta="309 座城市 · 日出日落 · 夏令时",
)

EN = dict(
    lang="en",
    brand="World Clock",
    kicker="Cross-timezone work",
    h1="Two cities,<br>one time that works",
    sub="See the overlapping working hours and copy a meeting time anyone can read.",
    city_a="Beijing",
    time_a="13:00",
    city_b="Dubai",
    time_b="09:00",
    slot="Overlap 13:00–18:00 Beijing",
    meta="309 cities · sunrise &amp; sunset · DST",
)

# 会议页专属卡：同一套模板，只换定位文案。
# 时间仍用北京 / 迪拜：两地都不实行夏令时，这组数字长期成立。
MEETING_ZH = dict(
    lang="zh",
    brand="世界时钟",
    kicker="会议规划",
    h1="一小时，<br>所有人都能开会",
    sub="选好城市，挑出共同的工作窗口，把每个人看到的当地时间一起发出去。",
    city_a="北京",
    time_a="13:00",
    city_b="迪拜",
    time_b="09:00",
    slot="推荐窗口 13:00–18:00（北京）",
    meta="重叠 5 小时 · 逐城当地时间",
)

MEETING_EN = dict(
    lang="en",
    brand="World Clock",
    kicker="Meeting planner",
    h1="One hour,<br>everyone can make it",
    sub="Pick the cities, get the best shared window, and send the time each side actually sees.",
    city_a="Beijing",
    time_a="13:00",
    city_b="Dubai",
    time_b="09:00",
    slot="Best window 13:00–18:00 Beijing",
    meta="5h overlap · local times for everyone",
)

PAIR_SHELL = """
<!doctype html>
<html lang="{lang}">
<head><meta charset="utf-8">
<style>
  * {{ box-sizing: border-box; margin: 0; }}
  body {{
    width: 1200px; height: 630px; overflow: hidden;
    background: {void}; color: {ink};
    font-family: "Noto Sans CJK SC", "Noto Sans", sans-serif;
    -webkit-font-smoothing: antialiased;
    position: relative; display: flex; flex-direction: column;
    justify-content: space-between; padding: 64px 72px;
  }}
  body::before {{
    content: ""; position: absolute; inset: 0;
    background:
      radial-gradient(760px 520px at 12% -12%, rgb(46 230 197 / 0.16), transparent 62%),
      radial-gradient(620px 440px at 96% 8%, rgb(255 180 84 / 0.10), transparent 64%);
  }}
  .row {{ position: relative; display: flex; align-items: center; gap: 14px; }}
  .dot {{ width: 14px; height: 14px; border-radius: 999px; background: {mint};
         box-shadow: 0 0 26px {mint}; }}
  .brand {{ font-size: 30px; font-weight: 600; letter-spacing: .02em; }}
  .kicker {{ margin-left: auto; font-size: 19px; letter-spacing: .22em;
            text-transform: uppercase; color: {mint}; }}
  .pair {{ position: relative; }}
  .pair .city {{ display: block; font-size: 108px; line-height: 1.04; font-weight: 700;
                letter-spacing: -0.03em; white-space: nowrap; }}
  .pair .second {{ display: flex; align-items: baseline; gap: 20px; }}
  .pair .arrow {{ color: {mint}; font-size: 82px; font-weight: 400; line-height: 1; }}
  p.sub {{ position: relative; margin-top: 26px; font-size: 30px; line-height: 1.4;
          color: {ink_dim}; max-width: 920px; }}
  .footer {{ position: relative; display: flex; align-items: flex-end;
            justify-content: space-between; gap: 24px; font-size: 20px; color: {ink_faint}; }}
</style></head>
<body>
  <div class="row">
    <span class="dot"></span>
    <span class="brand">{brand}</span>
    <span class="kicker">{kicker}</span>
  </div>
  <div>
    <div class="pair">
      <span class="city">{city_a}</span>
      <span class="second"><span class="arrow">↔</span><span class="city">{city_b}</span></span>
    </div>
    <p class="sub">{sub}</p>
  </div>
  <div class="footer"><span>{foot_left}</span><span>{foot_right}</span></div>
</body></html>
"""

PAIR_COPY = {
    "en": dict(
        kicker="Meeting planner",
        sub="One hour that works on both sides.",
        foot_left="World Clock · Meeting planner",
        foot_right="24-hour axis · local times · .ics export",
    ),
    "zh": dict(
        kicker="会议规划",
        sub="一小时，两边都能开会。",
        foot_left="世界时钟 · 会议规划",
        foot_right="24 小时轴 · 逐城当地时间 · 导出 .ics",
    ),
}

COMMON = dict(void=VOID, ink=INK, ink_dim=INK_DIM, ink_faint=INK_FAINT, mint=MINT, line=LINE)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        # 本机 Playwright 的 chromium 可能没装；有系统 chromium 就用它。
        # 云主机镜像里是 /usr/local/bin/chromium，可用 CHROMIUM_PATH 覆盖。
        executable = os.environ.get("CHROMIUM_PATH", "/usr/local/bin/chromium")
        launch = {"args": ["--no-sandbox"]}
        if Path(executable).exists():
            launch["executable_path"] = executable
        browser = pw.chromium.launch(**launch)
        page = browser.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
        for name, data in (
            ("og-zh", ZH),
            ("og-en", EN),
            ("og-meeting-zh", MEETING_ZH),
            ("og-meeting-en", MEETING_EN),
        ):
            page.set_content(SHELL.format(**COMMON, **data))
            page.wait_for_timeout(120)  # 等字体真正上屏，否则会截到 fallback 字形
            target = OUT / f"{name}.png"
            page.screenshot(path=str(target))
            print(f"wrote {target} ({target.stat().st_size // 1024} KB)")
        # 城市对分享卡：同一套模板，城市名来自 meeting-pairs.json（测试与 tz-core 对齐）
        pairs = json.loads(PAIRS_FILE.read_text(encoding="utf-8"))["pairs"]
        for pair in pairs:
            for lang in ("en", "zh"):
                a, b = pair["names"][lang]
                page.set_content(PAIR_SHELL.format(
                    **COMMON,
                    lang=lang,
                    brand="世界时钟" if lang == "zh" else "World Clock",
                    city_a=a,
                    city_b=b,
                    **PAIR_COPY[lang],
                ))
                page.wait_for_timeout(120)
                target = OUT / f"og-pair-{pair['slug']}-{lang}.png"
                page.screenshot(path=str(target))
                print(f"wrote {target} ({target.stat().st_size // 1024} KB)")
        browser.close()


if __name__ == "__main__":
    main()

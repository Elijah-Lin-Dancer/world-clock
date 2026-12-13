#!/usr/bin/env python3
"""国家页真机复核（M2 ③）：控制台零错、无横向溢出、时间在走、中英一致。"""
import json
import sys
from playwright.sync_api import sync_playwright

BASE = "http://localhost:4321"
PAGES = [
    ("/zh/country/china/", "中国"),
    ("/zh/country/russia/", "俄罗斯"),
    ("/zh/country/canada/", "加拿大"),
    ("/zh/country/united-states/", "美国"),
    ("/country/canada/", "Canada"),
    ("/zh/countries/", "全部国家"),
    ("/countries/", "All countries"),
]

fails = []


def check(cond, why):
    if not cond:
        fails.append(why)
    return cond


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    errors = []
    page.on("console", lambda m: errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))

    for path, expect in PAGES:
        errors.clear()
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(1200)

        # 1. 控制台零错
        check(not errors, f"{path} 控制台有错：{errors[:3]}")

        # 2. 无横向溢出
        overflow = page.evaluate(
            "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
        )
        check(overflow <= 1, f"{path} 横向溢出 {overflow}px")

        # 3. 关键内容在
        body = page.inner_text("body")
        check(expect in body, f"{path} 缺预期文字「{expect}」")

        # 4. 恰好一个 h1
        h1 = page.locator("h1").count()
        check(h1 == 1, f"{path} h1 数量 = {h1}")

        # 5. 时间在走（等 2 秒后大时钟应变化）
        if "/country/" in path and path.count("/") in (3, 4):
            el = page.locator('[data-live="time"]').first
            t1 = el.inner_text()
            page.wait_for_timeout(2100)
            t2 = el.inner_text()
            check(t1 != t2, f"{path} 大时钟没有走动：{t1} → {t2}")

        print(f"  · {path} ok")

    # 6. 中英成对：中文页的语言切换链接指向英文对应页
    page.goto(BASE + "/zh/country/china/", wait_until="networkidle")
    href = page.get_attribute("a[hreflang='en']", "href")
    check(href is not None and "/country/china" in href, f"语言切换链接异常：{href}")

    # 7. 首页 footer 有国家索引入口（防孤岛，ADR 0013 决策 3.6）
    page.goto(BASE + "/", wait_until="networkidle")
    footer_links = page.eval_on_selector_all(
        "footer a", "els => els.map(e => e.getAttribute('href'))"
    )
    check("/countries" in footer_links, f"首页 footer 缺 /countries 入口：{footer_links}")
    check("/zones" in footer_links, f"首页 footer 缺 /zones 入口：{footer_links}")

    # 8. 国家页 → 时区页的横向链接可达
    page.goto(BASE + "/country/china/", wait_until="networkidle")
    zone_links = page.eval_on_selector_all(
        "a[href*='/zone/']", "els => els.map(e => e.getAttribute('href'))"
    )
    check(len(zone_links) >= 2, f"国家页缺时区页链接：{zone_links}")
    if zone_links:
        r = page.goto(BASE + zone_links[0], wait_until="domcontentloaded")
        check(r.status == 200, f"时区页链接不可达：{zone_links[0]} → {r.status}")

    browser.close()

print()
if fails:
    print(f"❌ {len(fails)} 处失败：")
    for f in fails:
        print("   -", f)
    sys.exit(1)
print("✅ 真机复核全过")

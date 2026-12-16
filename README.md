<div align="center">

# 🌍 World Clock

### 🕰️ 跨时区协作工具：从「那边几点」走到「这个会定在几点」

<p>
  <img alt="Node ≥ 22.23.4" src="https://img.shields.io/badge/Node-%E2%89%A522.23.4-339933?logo=nodedotjs" />
  <img alt="pnpm 12.16.1" src="https://img.shields.io/badge/pnpm-12.16.1-FF5E13?logo=pnpm" />
  <img alt="Astro 7.4.14" src="https://img.shields.io/badge/Astro-7.4.14-8B1B0A?logo=astro" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript" />
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare" />
  <img alt="双语" src="https://img.shields.io/badge/Language-%E4%B8%AD%E6%96%87%20%2F%20English-blue" />
  <img alt="683 条测试" src="https://img.shields.io/badge/Tests-683%20passing-2EA44F?logo=vitest" />
  <img alt="MIT License" src="https://img.shields.io/badge/License-MIT-green" />
</p>

🔗 **在线访问**：<https://world-clock.linyvlin718.workers.dev>

</div>

![World Clock 演示](docs/demo/world-clock-demo.gif)

*8.4 秒演示：3D 地球（晨昏线按真实太阳直射点计算）→ 会议规划（午休、公平性、夏令时提示）→ 城市页小结。*

## ✨ 亮点速览

| 🧭 能力 | 🔍 说明 | 📍 入口 |
|---|---|---|
| ⏱️ 时钟与换算 | 2–4 城对照，处理偏移、跨日历日与夏令时边界 | `/` `/clock` `/converter` |
| 🌐 3D 地球 | 自绘 WebGL，不依赖 three.js / cobe；晨昏线随真实太阳直射点变化；城市当地时间与首页时钟对齐 | `/earth` |
| 🤝 会议协调器 | 推荐重叠工作时段，标注午休、负担与公平性、假期和 DST 提示；给出未来 7 天 Top 3，可分享链接并导出 `.ics` | `/meeting` |
| 🧩 城市对与指南 | 100 组城市对落地页、30 篇城市指南、59 篇场景指南、12 条时区冷知识 | `/meeting/pairs` `/city-guide` `/guides` `/facts` |
| 🗂️ 我的城市 | 本地收藏、独立页、PWA 可安装、离线外壳 | `/my-cities` |
| 🧷 嵌入时钟 | 2–4 城 iframe，明暗主题，独立 HTML，不加载站点 JS/CSS | `/embed/clock/` |
| 🌌 首页 Canvas 星空 | 逐星闪烁、鼠标 / 滚动视差、星座连线与流星层；按设备性能自动降档；尊重 `prefers-reduced-motion` | 首页 |

## 📦 工程规模

| 📊 指标 | 实测结果 |
|---|---:|
| 静态页 | 3022 个（1511 对中英双语；404 页另计） |
| Sitemap | 3014 条 URL |
| 301 规则 | 486 条 |
| 站内链接 | 50490 条 |
| 测试 | 683 条 / 68 个文件（`tz-core` 228 + `site` 455） |
| i18n 字典 | 503 个键，两语齐平且全部在用 |
| 城市 / 时区 / 国家 | 921 座城市（309 代表城 + 612 扩展城）· 317 个时区 · 17 个国家 |
| 内容资产 | 59 篇场景指南 · 100 组城市对 · 30 篇城市指南 · 734 张城市实景照 |

## 🚀 快速开始

### 环境要求

- Node.js ≥ 22.23.4（`.nvmrc` 锁定 22.23.5）
- pnpm 12.16.1（版本由根 `packageManager` 锁定）

### 本地运行

```bash
pnpm install
pnpm dev
```

- 英文版：<http://localhost:4321/>
- 中文版：<http://localhost:4321/zh/>
- 线上路由口径：英文无前缀 `/`，中文带前缀 `/zh/`；旧 `/en/*` 301 回根路径。

### 常用命令

```bash
pnpm test          # 运行全量测试
pnpm check         # 类型检查与 Astro 校验
pnpm build         # 生成静态产物到 apps/site/dist
pnpm check:dist    # 双语、SEO、sitemap、301 与站内链接校验
```

## 🏗️ 架构与目录

Astro 在构建期生成全站静态 HTML；Cloudflare Workers 只承担静态资源托管。**没有后端、没有数据库、运行时没有 API 请求。**

```text
apps/site/                  Astro 静态站；脚本按页挂载，地球几何与星空按需加载
  src/pages/                城市 / 时区 / 国家 / 指南 / 会议 / 城市对 / 城市指南 / embed
  src/lib/                  tz-core 之上的产品逻辑：会议、公平性、假期、地球、PWA
  public/                  manifest、service worker、OG 卡、城市照片
packages/tz-core/           所有时区与太阳运算的唯一实现，零 DOM 依赖
  data/                    人工资产：中文城市名、坐标补丁、时区归属修正
  scripts/                 生成器：cities / zones / countries，产物带 tzdb 版本戳
  src/generated/           ⚠️ 生成物勿手改，CI 校验新鲜度
docs/                       ADR、验收标准、DST 矩阵、技术文章、演示素材
```

两条硬约束写在 CI 里，不靠自觉：

1. **页面不许自己算时区。** 偏移、夏令时、历史变更一律走 `packages/tz-core`；页面里出现 `new Date().getTimezoneOffset()` 就是 bug。
2. **文案不许硬编码在组件里。** 一律走 i18n 字典；`check:i18n` 校验键位、两语齐平和残留文案。

## 🧠 关键技术决策

20 篇 ADR 全文见 [`docs/decisions/`](docs/decisions/)。这里只列影响产品形态的关键结论：

| 决策 | 结论 | 原因 |
|---|---|---|
| 3D 地球 | 自绘 WebGL，不用 three.js / cobe | cobe 的光照方向写死，做不出随季节变化的真实晨昏线；自绘后无第三方渲染依赖 |
| 晨昏线 | 每帧传入真实太阳直射点向量 | 固定夜景贴图或写死方向光，冬至夏至一个样；直射点由 `subsolarPoint()` 用 NOAA 解析式计算 |
| 国界画法 | 有符号距离场，不用二值掩码 | 二值图重采样会把连续国界打成点阵，缩小后容易出现颗粒感 |
| 球面配色 | 一族蓝绿 + 一族暖色 + 中性白 | 多个色相族并存时，需要能分清「陆地颜色」和「我的城市」标记 |
| 中国地图 | 自然资源部标准地图口径（DataV `100000_full`） | 34 个省级行政区含台港澳，九段线独立绘制 |
| 城市层 | 矢量多边形，不用贴图 | 宽贴图跨 360° 后经度像素不足，容易糊成一团雾 |
| 城市数据 | 两层：309 代表城 + 612 扩展城 | 时区页需要「一国一城」，城市页需要「稠密可搜」；扩展表懒加载 |
| 会议窗口 | 午休切分 + 负担 / 公平性 + DST / 假期 | 「有重叠」不等于「对所有人都合理」；需要说清谁在承担成本 |
| 城市对 / 指南 | 构建期生成，不查库 | 100 组走廊、30 城指南的窗口与假期在构建时算好，页面保持纯静态 |
| embed | 独立 HTML，不加载站点 JS / CSS | iframe 只该放 2–4 个时钟；把地球和导航塞进去会拖累嵌入页 |
| 托管 | Cloudflare Workers 静态资源 | 静态请求可由 Workers 承载；后续如需后端能力，可在同一部署链路扩展 |

## 🗺️ 数据来源与可信度

| 数据 | 来源 | 说明 |
|---|---|---|
| 时区规则 | `@vvo/tzdb` 6.211 / tzdata **2026f** | 偏移永远问 ICU，不手写；版本戳写进生成物，`check:gen` 校验一致性 |
| 国界 / 城市建成区 / 州界 | Natural Earth 50m | 全球底图的公开事实标准 |
| 中国行政区划 | DataV `100000_full` | 含 adcode `100000_JD` 九段线；几何自交的 20 个省做 `buffer(0)` 修形 |
| 城市照片 | Wikimedia Commons | 734 座有实景照，三档尺寸；缺图用本国封面兜底并标注「示意图」 |
| 敏感地区归属 | `data/region-owner.ts` | 克什米尔、西撒哈拉、科索沃等按主权归属单独建表 |
| 太阳位置 | NOAA 简化解析式 | 赤纬误差 < 0.01°；验收判据 1°；测试见 `solar.test.ts` |

## ✅ 测试与校验

```bash
pnpm test
pnpm check
pnpm build
pnpm check:dist
```

- **DST 矩阵**：9 条，覆盖纽约 2027 未来规则、加德满都 +5:45、尤克拉 +8:45、查塔姆 +13:45、豪勋爵岛 30 分钟回拨、上海 1988 历史夏令时、莫斯科 2014 偏移、萨摩亚 2011 整日消失。见 [`docs/DST-TEST-MATRIX.md`](docs/DST-TEST-MATRIX.md)。
- **太阳直射点**：二分二至赤纬、一年振幅、UTC 12:00 经度、6 小时西移 90°、与 `zonedAt()` 闭环、向量反解一致。
- **产物级**：3022 页全部有对应文件，50490 条站内链接零坏链，486 条 301 目标全部存在。
- **i18n**：1511 对路由等价，503 个字典键全部在用，英文页无 CJK 残留。

### 性能口径

- 历史 Lighthouse 基线使用 12.8.2、headless 移动端模拟、同一页面 3 次取中位数。
- 首页 WebGL 在 headless 下走 SwiftShader；真实 GPU 的 LCP 通常更好，因此这些数字只用于同环境前后对比，不作为跨设备承诺。
- 真实移动设备、后台标签页、微信内置浏览器中的复测尚未完成。

## 🧭 明确边界

「越大越好」不是第一版范围。当前主动不做：

- **193 国全量国家页**：内容量最大、边际价值最低；现在只做 17 国，用「能凑出 ≥12 座有中文名的城市」作为数据门槛自动筛选。
- **账号体系 / 团队看板**：需要账号与权限模型，过早做会锁死交互设计。
- **开放 API / SDK**：没有数据沉淀前，开放出来只是套壳。
- **第三门语言**：架构可扩（加语言只加内容目录、不改代码），当前只有 zh / en。
- **移动 App / 小程序 / 广告位**：分发包与变现都排在「有人用」之后。

## ⚠️ 已知未完成

诚实列在这里，避免被当成已完成：

- **微信真机复核未做**：`docs/S6-真机复核清单.md` 要求微信内置浏览器（WKWebView / XWeb）实测；本地只有 Chromium，不能用模拟器替代。
- **386 座外国城市在中文页仍显示英文名**：中文名表只收通行译名，宁可回退英文也不生造。
- **W-10 属上游**：Astro / SVGO 的 SVG 优化告警，不在本站代码内。
- **W-46 已接受风险**：旧 token 保留，未强制轮换。
- **月球 0–60 秒逐帧未补**：当前月相按时间计算，缺少一分钟级逐帧截图归档。
- **线上 HTML 内容核对受网络限制**：VM 与浏览器无法稳定直连 `workers.dev`，只能靠 Cloudflare 部署记录或人工打开核对。
- **Search Console 基线需账号与抓取**：索引量、展现、点击、CTR、平均排名需要账号权限和 Google 抓取后补测。

## 📚 文档索引

| 文档 | 内容 |
|---|---|
| [`docs/00-立项三行.md`](docs/00-立项三行.md) | 目标假设与可证伪点 |
| [`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md) | 验收标准 M1–M7 |
| [`docs/decisions/`](docs/decisions/) | 20 篇 ADR：托管、框架、接口契约、地球、内容层、地图口径…… |
| [`docs/DST-TEST-MATRIX.md`](docs/DST-TEST-MATRIX.md) | 9 条 DST 测试矩阵与边界 |
| [`docs/essays/why-most-3d-globes-have-fake-terminators.md`](docs/essays/why-most-3d-globes-have-fake-terminators.md) | 晨昏线技术文章 |
| [`docs/demo/`](docs/demo/) | 8.4 秒演示 GIF 与静态架构图 |
| [`HANDOVER.md`](HANDOVER.md) | 项目交接文档：怎么接、哪里险、待办优先级 |

## 🧩 原创性与许可

本站为独立开发的原创项目，与任何现有时间查询站点无关联、未获其授权、未使用其内容。页面文章为自行撰写；时区数据来自公开的 IANA 时区数据库（经 `@vvo/tzdb` 分发），地图几何来自 Natural Earth（公有领域）与 DataV 行政区划数据；城市照片来自 Wikimedia Commons，遵循各自许可并在页面上标注来源。

MIT License，见 [`LICENSE`](LICENSE)。

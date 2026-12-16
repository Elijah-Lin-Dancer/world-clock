# HANDOVER — 世界时钟项目交接文档

> 写给接手本项目的开发者。目标只有一个：让你在最短的时间内**安全地**接过这颗球——知道它是什么、怎么跑、哪里有雷、什么不能动、接下来该做什么。
> 本文档与 README 互补：README 写「是什么、到哪步、怎么跑」，本文写「怎么接、哪里险、为什么是这样」。事实全部来自仓库与实际执行记录，没有猜测项；少数无法确证的地方明确标了「未确认」。

---

## 0. 一分钟速览

| 项 | 值 |
|---|---|
| 项目 | world-clock，跨时区协作工具：查时间 → 找重叠工作时段 → 生成可直接粘贴的会议时间 |
| 线上 | <https://world-clock.linyvlin718.workers.dev>（`main` 分支推送后自动部署） |
| 仓库 | <https://github.com/Elijah-Lin-Dancer/world-clock> |
| 技术栈 | Astro 7 静态站 + TypeScript + pnpm workspace + 自绘 WebGL（无 three.js）+ Cloudflare Workers |
| 规模 | 3022 个静态页（1511 对双语；sitemap 3014 条）· 921 城（309 代表城 + 612 扩展城）· 317 时区 · 17 国 · 59 篇场景指南 · 100 组城市对 · 30 篇城市指南 |
| 能力 | 查时间 + 会议协调 + 3D 地球 + 城市对落地页 + 城市指南 + 我的城市/PWA + iframe embed |
| 健康度 | 测试 **683 条全绿**（tz-core 228 + site 455，68 个文件）；CI 五步全过；构建稳定 |
| 差异化 | 3D 地球的晨昏线按真实太阳直射点计算（竞品用固定夜景图）；会议协调器自动挑窗口、逐城列出当地时刻，并输出可粘贴文本 |
| 文档 | `README.md`（现状）· `HANDOVER.md`（本文）· `AGENTS.md`（施工约定）· `docs/ACCEPTANCE.md`（验收标准 M1–M7）· `docs/decisions/`（20 篇 ADR） |

**最重要的一句话**：这个项目的一切设计都服务于两个硬判据——晨昏线必须真实（M5-3「唯一不能妥协」）、页面不许自己算时区（一律走 `tz-core`）。动代码前先想清楚这两条。

---

## 1. 快速上手（目标：15 分钟内本地跑通）

### 环境要求

- **Node ≥ 22.23.4**（Astro 7 硬要求，低于此版本 `astro build` 直接拒绝启动；实测 v22.22.3 被拒）。版本由 `.nvmrc` 锁定 22.23.5，建议 `nvm use`。
- **pnpm**，版本由根 `package.json` 的 `packageManager` 字段锁定。
- 无数据库、无后端依赖、无 API key——本地开发不需要任何凭据。

### 首次跑通清单

```bash
pnpm install        # 装依赖（workspace 3 个包）
pnpm test           # 683 条测试，应全绿
pnpm check          # astro check 类型检查，应 0 error 0 warning
pnpm build          # 产物在 apps/site/dist，应报 3023 页（含 404）
pnpm check:dist     # 产物级校验：双语 / SEO / sitemap / 301，应全过
pnpm dev            # http://localhost:4321/ 是英文版，/zh/ 是中文版
```

五步全过，说明环境健康，可以开始干活。任何一步红，先看第 7 节「已知坑」。

### 常用命令速查

| 用途 | 命令 |
|---|---|
| 全量测试 | `pnpm test`（递归跑所有包，`--no-bail`，一个包红了不影响看另一个包的结果） |
| 只跑 site 测试 | `pnpm --filter @world-clock/site test` |
| 只跑 core 测试 | `pnpm --filter @world-clock/tz-core test` |
| 重跑城市数据生成器 | `pnpm -F @world-clock/tz-core gen:cities` |
| 生成物新鲜度校验 | `pnpm -F @world-clock/tz-core check:gen`（CI 第一步） |
| 本地预览构建产物 | `cd apps/site && npx serve dist -l 4321` |
| i18n 单项校验 | `pnpm check:i18n` / `check:seo` / `check:redirects`（`check:dist` = 三者串联） |

---

## 2. 仓库结构

```text
apps/site            Astro 静态站，3022 页
  src/lib/           核心客户端逻辑：globe.ts（WebGL 地球）、标签避让、时钟引擎、会议与 PWA
  src/components/    按页挂载的组件（页面只带自己需要的那一小段 JS）
  src/pages/         en（无前缀）与 zh（/zh/ 前缀）两套路由，一一对应（含会议 / 城市对 / 指南 / embed / 我的城市 / play）
  src/i18n/          文案字典，组件里不许硬编码文案
  src/styles/global.css   全站样式：语义类（.page-title 等）、.card 体系、双轨主题变量
packages/tz-core     所有时区运算的唯一实现，零 DOM 依赖，可独立测试
  data/              人工资产：中文城市名、坐标补丁、时区归属修正、国家城市清单
  scripts/           生成器：cities / zones / countries，产物带 tzdb 版本戳
  src/generated/     ⚠️ 生成物，勿手改，CI check:gen 校验新鲜度
apps/app             占位（.gitkeep），未来后端 App 的位置，目前是空的
packages/globe       占位（.gitkeep），目前球体逻辑都在 apps/site/src/lib/globe.ts
docs/                立项、计划、验收标准、20 篇 ADR、真机复核清单、DST 矩阵、技术文章、演示素材
.github/workflows/   ci.yml：verify（五步）→ deploy
```

### 两条 CI 拦死的硬约束（不靠自觉）

1. **页面不许自己算时区。** 偏移、夏令时、历史变更一律走 `packages/tz-core`；页面里出现 `new Date().getTimezoneOffset()` 就是 bug。
2. **文案不许硬编码在组件里。** 一律走 i18n 字典，`check:i18n` 会拦住键缺失和两语不齐平。

---

## 3. 架构关键模块

### 3.1 packages/tz-core

所有时间真相的唯一来源。数据链路：`@vvo/tzdb`（tzdata 2026f）→ 生成器（`scripts/`）→ `src/generated/`。**改 data/ 下的源表后必须重跑生成器**，否则 CI 第一步 `check:gen` 直接拦下。

- `data/zh-city-names.ts`：中文城市名，key 必须是真实 IANA zone，写错会让构建失败。
- `data/region-owner.ts`：敏感地区归属单独建表（克什米尔、西撒哈拉、科索沃等），不依赖底图默认值。**中国地图口径是自然资源部标准地图**（DataV `100000_full`，含九段线）——这是刻意决策，不要换成外来底图，详见 ADR 与 README 第四节。

### 3.2 apps/site/src/lib/globe.ts —— 自绘 WebGL 地球

约一千余行的单文件渲染器（vertex/fragment shader 以字符串内嵌）。**改动前必读五条**（来自 `AGENTS.md`，每条都是踩过的坑）：

| 事实 | 为什么 |
|---|---|
| 地理坐标 = 世界坐标，相机绕着转 | 太阳向量是地理空间的常量。反过来做（球转相机定）就得让 `uSun` 跟着转，每次转向都可能转错符号 |
| 经纬度 ↔ 三维向量只有一对逆运算 | `P = (cos lat·sin lng, sin lat, cos lat·cos lng)`，反解 `lat = asin(y), lng = atan2(x, z)`。`solar.ts` 与 shader 必须同源 |
| `spin` 就是屏幕正中的经度 | 验证视角：`project(lat,lng,spin,pitch)` 与锚点 `transform` 差值应 < 0.5px |
| 陆地掩码白色 = 陆地 | `gen-earth-mask.py` 曾写反过一次，地球变成「海洋凸起」，肉眼极难发现，必须用已知坐标校验 |
| 球缘必须代数连续 | 球内输出与球外 halo 在 `rr→1` 处要相等，否则夜面留一圈比背景还亮的青边 |

验证晨昏线**不要靠看图**：用 `?sunLat=&sunLng=` 传直射点，做像素剖面测同一纬度昼夜两侧亮度比。

### 3.3 标签避让 —— 两套独立实现

- `globe-labels.ts`（首页 WebGL 球，DOM 标签）：矩形碰撞 + keepOut + 分档预算（3/6/10/16），mandatory 项才常显。**「不出界」是硬约束**，不是代价函数里可被买通的一项——出界面积小于盖点代价时，纯代价函数会主动选出界位置，这是实测教训。
- `earth-labels.ts`（`/earth/` 页 Canvas 2D）：纯函数、无 DOM，按字宽估算盒子的贪心占位。
- **几何对齐教训**：`.globe-label` 是 18×18、以锚点为中心的命中区按钮，CSS 的 `left: var(--label-off)` 是相对**按钮边缘**算的，布局器必须用 `d - BUTTON_HALF` 对齐，否则差 9px，所有「不出界」保证失效。测试与实现里的几何必须镜像。

### 3.4 主题与视觉体系

- **双轨主题**：深色为主（地球是核心资产），浅色为辅。`data-theme` 在 `html` 上，变量定义在 `global.css` 的 `:root`（深色）与 `[data-theme="light"]` 作用域。首页与 `/earth/` 锁深色，二级页跟随切换。
- **`.card` 体系**：白/深卡底 + 主题化投影（`--wc-card-shadow` 浅色两层、深色一层极淡）+ 嵌套卡用底色不用投影（`--wc-nested-card`）。这套规则被 `card-theme.test.ts` 钉住，别「简化」掉。
- **页面骨架语义类**：`.page-title`（30px/600）、`.page-title-lg`（44px，仅 `/clock/` 刻意例外）、`.page-sub`、`.page-h2` 等。新页面直接用语义类，不要各写一套 Tailwind 字号。
- **色彩预算**（球面）：一族蓝绿（海/陆/洲界/海岸/高光/大气）+ 一族暖色（晨昏橙/夜灯黄/太阳点/定位橙）+ 中性白（国界）。**薄荷点 `#2ee6c5` 是画面唯一的高饱和薄荷**（已选城市语义），任何新元素都不得再用同色。完整论证见 ADR 0019。

---

## 4. 质量体系

### 4.1 测试怎么用

683 条测试不是装饰，**相当一部分钉住的是视觉与交互决策**，防止将来被无意「优化」回去：

| 测试文件 | 钉住什么 |
|---|---|
| `starfield-canvas.test.ts` | 运行时档位、固定种子星点边界、邻近连线端点合法性与去重 |
| `globe-shader.test.ts` | 距离场画法、导数扩展前缀顺序、经纬网分级、球缘辉光参数、色彩预算取值 |
| `card-theme.test.ts` | `.card` 必须有底色与分主题投影、嵌套卡规则 |
| `globe-labels.test.ts` | 标签几何（含 9px 错位回归）、不出界硬约束、预算分档 |
| `earth-labels.test.ts` | `/earth/` 标签避让纯函数的 8 条行为 |
| `city-passport.test.ts` | 零印章整条隐藏、徽章与护照页同源、「下一枚」推算、说明行去重与三种操作接线、护照页徽章的「还差多少」与细进度条 |
| `meeting-recent.test.ts` | 会议最近城市组合：坏存档容错、两城起步、去重置顶、最多 4 组、只存城市不存日期；存储键 `world-clock.meeting.recent.v1` |
| 其余 | tz-core 时区运算、i18n 完整性、各页面逻辑 |

**改 shader 或 CSS 前先跑相关测试**；若你的改动是刻意的视觉决策，走 ADR 并同步更新断言，不要直接删测试。

### 4.2 check:dist 在查什么

产物级四件事：双语 1511 对路由一一等价、无 CJK 残留进英文页、SEO（标题唯一/canonical/sitemap 对齐/结构化数据可解析，sitemap 3014 条）、486 条 301 规则无链无环。

### 4.3 视觉与性能审计方法（重要：工具在仓库外）

- 视觉审计与性能脚本目前**没有提交进仓库**。方法论已沉淀在 ADR 0019 与各次提交信息里；如需重建：Playwright（Python）+ `xvfb-run -a` + Chromium `--use-gl=swiftshader --enable-unsafe-swiftshader` 有头模式，静态预览用 `npx serve dist -l 4321`。接手后若要长期用，建议收进仓库（注意脚本里有大量针对本项目的临时假设，需要清理）。
- **性能测量方法论**：机器 load 高时噪声远大于差异，务必两版本**交替跑 3 轮取中位数**；主指标用 `PerformanceObserver('longtask')` 而非 fps（fps 在无头/软渲染下不可信）。曾有结论：经纬网每帧导数计算的开销在噪声内，不可测量。

---

## 5. 部署链路与 CI（门禁已生效）

### 5.1 链路

`.github/workflows/ci.yml`：push 到 `main` 触发 `verify` job（生成物新鲜度 → 类型 → 测试 → 构建 → 产物校验，全绿才继续）→ `deploy` job（wrangler deploy 到 Cloudflare Workers）。

### 5.2 门禁现状：已生效（2026-12-13）

2026-12-13 已完成三门禁配置：

1. GitHub 仓库已配置 `CLOUDFLARE_API_TOKEN`（Workers Scripts Edit）与 `CLOUDFLARE_ACCOUNT_ID`，`deploy` job 不再跳过；
2. Cloudflare 控制台已断开该 Workers 项目的 Git 集成，线上只由 GitHub Actions 的 `deploy` job 更新；
3. `main` 已启用分支保护：要求 PR、0 approvals、必需检查 `校验`、合并前分支最新、禁止管理员绕过、禁止 force push / 删除。

实测证据：run #18（`d72f5be`）的 `校验` 与 `部署到 Cloudflare` 均 success，日志确认上传 2730 个文件并部署 `world-clock`；对 `main` 直推空提交被拒，返回 `GH006: Protected branch update failed`、`Changes must be made through a pull request`、`Required status check "校验" is expected`。

历史事故保留为教训：2026-12 曾有 CI 连续 5 次 failure、线上仍由 Cloudflare Git 集成自动更新的阶段；该链路已经关闭。

### 5.3 域名与 URL

单一来源：`apps/site/src/config.ts` 的 `SITE_URL`。换域名只改这一处，canonical / sitemap / 分享卡全部跟着走。

---

## 6. 已知坑清单（血泪换来的，逐条都是真实事故）

1. **readonly 数组 push，测试全绿但 CI 红**。`guideEntries()` 返回 `readonly GuideEntry[]`，写 `Map<string, typeof entries>` 会把只读约束带进桶，`push()` 报类型错误。vitest 不覆盖类型、Astro 运行时不管，但 `pnpm check` 红 → verify 红 → deploy 不执行。教训：**提交前本地跑一遍完整 `pnpm check`**，别只跑测试。
2. **距离场纹理绝不能开 mipmap**。国界纹理是有符号距离场，开 mipmap 会在缩小采样时把距离值平均掉，线条直接糊掉。同理，WebGL1 下 `OES_standard_derivatives` 必须 JS 侧 `gl.getExtension()` **且** shader 顶部显式 `#extension ... : enable`，且 `#extension` 必须排在任何非预处理语句之前——只做 JS 侧那一步是自举不起来的（这是经纬网「完全不可见」事故的根因）。
3. **经度 ±180° 接缝的假亮线**。对 `lat/lng` 直接求 `fwidth` 会在接缝处产生巨大导数。正确做法：对连续的三维法线 N 求导，再换算回 `dφ/dx`、`dλ/dx`。
4. **陆地掩码方向写反**。历史上发生过「陆地黑海洋白」的写反，地球变成海洋凸起且肉眼难辨。改掩码必须用已知坐标校验（6/6 通过才算对）。
5. **标签几何差 9px**。CSS 的 label 偏移是相对按钮边缘、布局器曾按锚点算，所有避让保证悄悄失效。两处几何必须镜像（测试里有同步的 `rectOf`）。
6. **`.card` 没有底色时，浅色主题整页发灰**。浅色下卡片底色是从页面背景透出来的，叠深蓝渐变后反而比背景暗（237 vs 242），像脏渍。教训：**每个「看起来只是配色」的改动，要在深浅两主题下都截图**。
7. **性能对比结论必须隔离噪声**。单轮对比会得出相反结论（实测有网格版本反而测出更低长任务）。交替多轮取中位数，否则会「优化」出不存在的问题。
8. **禁止写死 UTC 偏移**（AGENTS 铁律 6）：禁止三字母缩写（EST/CST/IST）当唯一标识，一切问 tz-core。

---

## 7. 已知未完成与待办（截至 2026-12-16）

总方案 v0.7 的代码与内容项已全部交付并上线（PR #35、#36 合并，Cloudflare 最新部署 `2026-12-16T05:26:00Z`）。剩余项只有外部验收与非阻塞记录，不再有排期内的开发任务。

### 7.1 外部验收（需要用户侧环境）

| 序 | 事项 | 说明 | 影响 |
|---|---|---|---|
| 1 | **M3 / S6 真机复核** | `docs/S6-真机复核清单.md` 要求微信内置浏览器（WKWebView / XWeb）实测，本地复核环境只有 Chromium | 高——微信里白屏等于丢掉国内大半流量，这条不能靠模拟器顶 |
| 2 | **线上 HTML 内容级核对** | 云主机与浏览器都无法直连 `workers.dev`，只能靠 Cloudflare deployment 记录或用户打开线上站核对 | 中——部署记录已确认，页面内容需用户侧确认 |
| 3 | **Search Console 索引 / 展现 / 点击基线** | 需要用户侧 Search Console 权限；当前没有索引量、展现、点击数据 | 中——收录与回访判断的依据 |

### 7.2 已知缺口与非阻塞记录

| 序 | 事项 | 说明 | 影响 |
|---|---|---|---|
| 4 | **386 座外国城市中文页显示英文名** | 中文名表只收通行译名，宁可回退英文也不生造（机器翻译会把 Nice 译成「好」）——刻意保守；612 座扩展城中 226 座已有中文名 | 中（内容质量） |
| 5 | **W-10 上游依赖** | `css-what` 3 个 moderate，等 Astro / SVGO 上游，不硬 override | 低 |
| 6 | **W-46 旧 Cloudflare token** | 按用户决定保留，风险接受，不催轮换 | 低 |
| 7 | **月球 0–60 秒逐帧** | 当前月相按时间计算，只有 0/90/180/270 四相位截图，缺一分钟级逐帧归档 | 低（动效取证） |
| 8 | **P2 团队看板 / P3 API** | README 第七节「不做什么」写明了原因，接手者不要轻易推翻 | — |

## 8. 协作约定（来自 AGENTS.md，接手前必读全文）

- **不可协商规则**：绝不编数据；结论必须有证据；一任务一确认；每次提交附验证证据（命令输出或截图路径）；时区数据只认 IANA。
- **禁改路径**：`.work/` 工作台账只追加不改旧行；`docs/decisions/` 只追加。
- **分支策略的现实**：AGENTS 约定「代码改动一律走分支」（ADR 0003 冻结后），但单人开发期间实际多次直推 `main`。接手后要么恢复分支流程，要么沿用直推——建议至少在多人协作开始前定死一条。
- **提交信息惯例（实际执行版）**：标题一行写「改了什么」；正文写动机、关键取舍与**验证证据**（测试数、构建结果、diff 数据）。历史上有过提交信息只写一半导致后人误判的教训，长式提交是当前实际惯例。
- **改 ADR**：任何与既有决策相悖的改动，先写新 ADR 说明为什么推翻旧的，不要静默改代码。

---

## 9. 数据来源与合规

| 数据 | 来源 | 许可要点 |
|---|---|---|
| 时区规则 | `@vvo/tzdb`（tzdata 2026f） | 偏移永远问 ICU，版本戳写进生成物 |
| 国界 / 建成区 / 州界 | Natural Earth 50m | 公有领域 |
| 中国行政区划 | DataV `100000_full` | 含九段线（adcode `100000_JD`）；20 个自交省做 `buffer(0)` 修形 |
| 城市照片 | Wikimedia Commons | 734 张（手机/信息卡 640×360、桌面 1× 900×506、桌面 2× 1200×675），遵循各自许可并在页面标注来源；缺图用本国封面兜底并标「示意图」 |
| 城市中文名 | `data/zh-city-names.ts`、`data/country-cities.ts`（`CITY_ZH`）、`data/city-extras.ts`（`EXTENDED_CITY_ZH`）人工维护 | 代表城 309/309 已有中文名；612 座扩展城中 226 座有中文名，其余 386 座回退英文（只收通行译名） |

本站为独立开发的原创项目，与任何现有时间查询站点无关联、未获其授权、未使用其内容。页面文章为自行撰写。

---

## 10. 决策索引（20 篇 ADR）

改动前先查有没有相关 ADR——大部分「为什么不用现成方案」的问题，答案都在这里：

| ADR | 主题 | 一句话结论 |
|---|---|---|
| 0001 | 托管与部署 | Cloudflare Workers 静态资源 |
| 0002 | 框架与目录结构 | Astro 7 + pnpm workspace |
| 0003 | tz-core 接口契约 | 时区运算唯一实现，契约冻结 |
| 0004 | 城市数据管线 | 生成器 + 版本戳，生成物勿手改 |
| 0005 / 0006 | 3D 地球 | cobe 做不出真实晨昏线 → 自绘 WebGL |
| 0007 / 0012 / 0013 / 0017 | 城市/时区/国家页粒度 | 「一国一城」与「稠密可搜」两层互补 |
| 0008 | 游戏化 | 城市猎手小游戏 |
| 0009 | 结构化数据 | 18 类 JSON-LD |
| 0010 | 跨日历日重叠 | 会议协调器的降级输出策略 |
| 0011 | 场景指南 | 内容层的组织方式 |
| 0015 | 关于页 | 内容边界与入口 |
| 0018 | 首页城市层与国家页地图 | 矢量多边形 + 标准地图口径 |
| 0019 | **球面视觉体系** | 距离场画法、色彩预算、球缘辉光、夜灯聚落——改球前必读 |
| 0020 | 英文默认语言 | 英文无前缀，中文移到 `/zh/`，旧 `/en/*` 301 回根路径 |
| 0021 | 动效引擎 | GSAP 编排 DOM/SVG UI 动效，CSS 保留微交互；不接管 3D 地球 |
| 0022 | 首页 Canvas 星空 | Canvas 2D 分档渲染星点、连线、视差与流星；减少动态偏好下只画静态帧 |

---

## 11. 最后的话

这个项目的代码风格是「每处反直觉的取值都留注释解释为什么」——shader 里每个系数、CSS 里每条主题规则、测试里每条断言，背后都有一个具体的观感问题或事故。接手时请保持这个习惯：**改之前先读懂注释里的为什么，如果你要推翻它，把新的为什么写下来**（注释或 ADR），而不是只改数字。

另外两句掏心窝的：

1. 晨昏线真实性是整个项目的灵魂判据，任何让「冬至和夏至看起来一样」的改动都是在毁掉这个产品的差异化，无论它让代码多简洁。
2. 「不做什么」清单（README 第七节）和它一样重要。每一条都能把 6 个月的 MVP 拖成 18 个月，有人提需求时先带他看那一节。

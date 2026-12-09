# AGENTS.md — 世界时钟项目

## 本项目是什么

**一句话**：跨时区协作工具——把「查那边几点」升级为「把会定下来」：查时间 → 找重叠工作时段 → 生成可直接粘贴的会议时间。v1.0 = P0（时钟 + 转换器）+ P0.5（3D 地球），中英双语。

**当前状态**：LIFECYCLE 段 0–3 完成（立项三行已确认 / 调研完成 / `ACCEPTANCE.md` 冻结 / ADR 0001–0004）。**M1 核心闭环已跑通**：309 城城市数据（gzip 17.3 KB）→ 首页选两城 → 显示两地时间 + 重叠工作时段 → 一键复制可粘贴文本。桌面与移动 Lighthouse 四类均 100。下一步 M1.5（3D 地球）。

## 线上环境

| 项 | 值 |
|---|---|
| 生产地址 | <https://world-clock.linyvlin718.workers.dev> |
| 托管 | Cloudflare Workers 静态资源（`wrangler.jsonc`：`assets.directory = ./apps/site/dist`） |
| 部署方式 | GitHub `main` 分支 push 触发 Workers Builds，**不需要本地手动 deploy** |
| 构建配置 | Build `pnpm install && pnpm run build`；Deploy `npx wrangler deploy`；Node 由 `.nvmrc` 锁定 22.23.5 |
| 域名单一来源 | `apps/site/src/config.ts` 的 `SITE_URL`，换域名只改这一处 |

## 可执行命令

实测环境：Node **v22.23.5**、pnpm **12.16.1**。**Astro 7 要求 Node `>=22.23.4`**——低于此版本 `astro build` 直接拒绝启动（实测 v22.22.3 被拒）。

| 用途 | 命令 | 实测结果（2026-12-08） |
|---|---|---|
| 安装 | `pnpm install` | `Scope: all 3 workspace projects` / `Done in 10ms` |
| 开发 | `pnpm dev` | `astro v7.4.14 ready in 132 ms` → `http://localhost:4321/` |
| 构建 | `pnpm build` | `2 page(s) built in 291ms` → `apps/site/dist/` |
| 测试 | `pnpm test` | **6 files / 58 passed**，0 failed，259ms（2026-12-08 第三批后） |
| 类型检查 | `pnpm check` | `tsc --noEmit` 通过，无输出 |
| 部署 | `git push origin main` | Cloudflare 侧实测：`Success: Build completed` → `Deployed world-clock` / `Uploaded 2 files`（2026-12-08 15:00 UTC） |

> 铁律 3a：以上为真实执行输出；换机器或升依赖后须重跑确认再改本表。

## 城市数据（改动前必读）

| 文件 | 能否手改 | 说明 |
|---|---|---|
| `packages/tz-core/src/generated/cities.ts` | **不能** | 脚本产物。手改会在下次生成时被覆盖 |
| `packages/tz-core/data/zh-city-names.ts` | 能（需 review） | 中文名，304 条。key 必须是真实 IANA zone，写错会让构建失败 |
| `packages/tz-core/data/en-city-names.ts` | 能（需 review） | 英文重音覆盖（`São Paulo` 而非 `Sao Paulo`） |
| `packages/tz-core/data/city-extras.ts` | 能（需 review） | 代表城市偏好、补充坐标、别名、排除名单、featured 顺序 |

改完重跑：`pnpm -F @world-clock/tz-core gen:cities`（会校验体积 ≤20 KB gzip 与中文名 key 合法性）。

## 3D 地球（改动前必读）

`apps/site/src/lib/globe.ts` 是**自绘 WebGL 渲染器**（2026-12-09 起，此前是 cobe 封装，见 ADR 0006）。改之前先读这五条：

| 事实 | 为什么 |
|---|---|
| **地理坐标 = 世界坐标，相机绕着转** | 太阳向量是地理空间的常量，光照不需要跟着视角变换。反过来做（球转、相机固定）就得让 `uSun` 跟着转，每次转向都可能转错符号 |
| **经纬度 ↔ 三维向量只有一对逆运算** | `P = (cos lat·sin lng, sin lat, cos lat·cos lng)`，反解 `lat = asin(y), lng = atan2(x, z)`。`solar.ts` 的 `subsolarVector` 和 shader 必须同源 |
| **`spin` 就是屏幕正中的经度** | 不是 cobe 那种 `phi`。要验视角对不对：`project(lat,lng,spin,pitch)` 算出来和锚点 `transform` 比，差值应 < 0.5px |
| **陆地掩码白色=陆地** | `gen-earth-mask.py` 写反过一次：陆地黑、海洋白，地球变成「海洋凸起」。而且海的形状也像大陆，**肉眼极难发现**，必须用已知坐标校验（6/6 通过才算对） |
| **球缘必须代数连续** | 球内输出和球外 halo 在 `rr→1` 处要相等。用固定颜色混合会在夜面留下一圈比背景还亮的青边 |

验证晨昏线不要靠看图：`?sunLat=&sunLng=` 传直射点，用像素剖面测同一纬度上昼夜两侧的亮度比。

**为什么不再用 cobe**：它的片元着色里亮度 = 点朝向相机的程度，整份 shader 里没有任何表示光源方向的量。晨昏线永远固定在球缘，冬至夏至一模一样——`ACCEPTANCE.md` M5-3 把这条写成「唯一不能妥协」，所以在它的架构里无解。

## 不可协商规则

1. **绝不编数据**：用户数、star 数、性能数字、时区规则版本，缺则标 `[待补测]`
2. **结论必须有证据**：取不到证写「未确认」，禁止推测
3. **一任务一确认**：产出清单/报告后停下等拍板，不连跑多个任务
4. **每次提交附验证证据**：命令输出或截图路径，无证据的提交视为未完成
5. **改动走分支或 worktree**，不直接推 main —— `[违规记录]` 2026-12-08 曾两次直推 main（#015、#018），因当时只有文档且无协作者；自 ADR 0003 冻结起，代码改动一律走分支
6. **时区数据只认 IANA**：禁止写死 UTC 偏移量，禁止用三字母缩写（EST/CST/IST）当唯一标识

## 禁改路径

- `.work/` — 工作台账，**只追加不改旧行**
- `docs/decisions/` — ADR，只追加

## 提交要求

- commit message 只描述「改了什么」，不写「为什么改 / 按什么流程改」（铁律 3d）
- 不写环境标识、绝对路径、本机用户名（铁律 3e）；失败与异常的技术事实必须保留

## 推送节奏（所有者定，2026-12-08）

**每完成一大步就推一次，防止遗漏。** 「一大步」的判定：

| 算一大步 | 不算（可攒） |
|---|---|
| 一个里程碑（M1 / M1.5 / M2…）有可验证产出 | 改错别字、调样式 |
| 一份文档定稿或一次 ADR 冻结 | 中间过程的草稿 |
| 一批测试从红转绿 | 单次重构未跑通 |
| 一次依赖升级并全量用例通过 | — |

**推送前必做**：`git status --short` 看清这次到底带了什么；确认没有 `.work/` 下的文件混进来。网络失败不算「跳过」，记进 `LEDGER.md` 并在下次推送时补上——**欠的推送要还，不能悄悄丢**。

## 凭据管理

- 所有令牌、密钥、API Key 记在 `.work/凭据记录.md`（**已被 `.gitignore` 忽略，永不入库**）
- 禁止把令牌写进代码、`.env.example`、日志、截图；需要时读环境变量
- 每次用完高权限令牌，评估是否立刻吊销；泄露过的令牌在收尾时统一替换
- 怀疑泄露时跑 `.work/凭据记录.md` 第五节的四条自检命令

## 按需加载（不常驻）

| 触发 | 加载 |
|---|---|
| 项目审查 / 收尾交付 / README 重写 / 去 AI 味 | 规范仓库《项目审查提示词库.md》，按任务编号执行，**一任务一确认** |
| 出论文 | 《论文模式.md》分两次喂：开工喂 H-3 / H-4 / H-11，收尾喂全文 |
| 长任务 / 多方案对比 / 反复调参 | 模块四（记账）+ 模块五（证据保全） |

> 说明：本项目为个人 MVP，按规范仓库 README「按场景选型速查」的个人项目一档执行——**只保留最小治理**，不照搬万字模板，不预装 spec-kit / OpenSpec / 多智能体编排。

# GSAP vs Motion — Motion Lab PoC 结果

2026-12-13 · 分支 `lab/motion-poc`（基线 `main` `62e8513`）

## 结论

**建议选 GSAP 作为“编排型 UI 动效”引擎，CSS 保留给微交互，Motion 不引入。**

Motion 的体积优势没有达到预登记门槛：只比 GSAP 小 1.3 KB gzip（约 4%），不是方案里假设的 25%。GSAP 在时间线编排、重播打断、SVG 进度和列表布局上更直接，且体积仍在 60 KB gzip 门槛内。代价是 GSAP 采用 GreenSock 标准许可（免费商用，但不是 MIT），需要一次许可证确认。

这个结论只适用于新手引导、城市卡、游戏 UI 这类“多段编排”。**首页 3D 地球继续用自绘 WebGL + rAF，不换成任何动效库。**

## 实验边界

做：

- `/lab/motion/{css,gsap,motion}/` 三页，同一套 DOM、同一套状态机、同一组时长。
- 场景 A：首航清单（进入、stagger、SVG 进度、印章、重播打断）。
- 场景 B：城市卡（添加、删除、重排、FLIP 布局、20 次循环清理）。
- 桌面 1440×1000 与手机 390×844；正常动效与 `prefers-reduced-motion: reduce`。
- 三页均 `noindex`，不链入生产导航，不进 sitemap；`/lab/` 从双语门禁中排除。

不做：

- 不改首页、`GlobeHome`、`globe.ts`、`global.css`。
- 不接真实新手引导/游戏逻辑。
- 不引入 React、Three.js、UI 组件库。
- 不做真实 iOS / 微信真机（N-03 仍单独做）。
- 不合并 main、不部署线上。

## 运行体积

构建产物，按页面入口 + 共享状态 chunk 计算；不是 Lighthouse 估算。

| 版本 | 原始 | gzip | brotli |
|---|---:|---:|---:|
| CSS | 7,416 B | 3,119 B | 2,788 B |
| GSAP | 85,055 B | 33,508 B | 30,464 B |
| Motion | 86,956 B | 32,196 B | 29,445 B |

共享 chunk：6,070 B 原始 / 2,530 B gzip / 2,295 B brotli。三页只加载各自入口 + 共享 chunk；没有互相污染。

读法：

- GSAP 与 Motion 都在 60 KB gzip 门槛内。
- Motion 比 GSAP 小 1,312 B gzip（3.9%），不满足“至少小 25%”的 Motion 胜出条件。
- 两者都比 CSS 基线多约 30 KB gzip；所以只在确有多段编排需求时引入，不为了“更顺滑”全站上引擎。

## Lighthouse 移动端

5 次运行取中位数；Performance-only，mobile 模拟；Lighthouse 13.8.0，Chromium headless。分数在 0.01 级别的差异不应当作排名依据。

| 版本 | Performance | FCP | LCP | CLS | TBT | Speed Index | TTI |
|---|---:|---:|---:|---:|---:|---:|---:|
| CSS | 0.95 | 921 ms | 921 ms | 0 | 248 ms | 1,072 ms | 1,444 ms |
| GSAP | 0.96 | 970 ms | 970 ms | 0 | 228 ms | 1,379 ms | 1,804 ms |
| Motion | 0.94 | 920 ms | 920 ms | 0 | 286 ms | 1,325 ms | 1,717 ms |

注意：

- 这是 lab 页，不是首页；LCP 数字不能直接外推到 3D 地球页。
- GSAP 的 LCP 比 CSS 高约 49 ms，仍低于“CSS 基线 + 200 ms”的门槛。
- Motion 的 TBT 中位数最高（286 ms），但运行间波动较大；不作一票否决。
- 三页 CLS 都是 0。

## 4× CPU 动画帧

5 次运行 × 2 场景，每次采样 1,400 ms；先做一次 warm-up，阻断 Service Worker；Chromium headless。单位 ms。

| 版本 | 场景 | p50 | p95 | max | >50 ms long task |
|---|---|---:|---:|---:|---|
| CSS | Replay | 16.7 | 16.8 | 50.0 | 0 |
| CSS | Shuffle | 16.7 | 16.8 | 33.4 | 0 |
| GSAP | Replay | 16.7 | 16.8 | 116.7 | 1 次，74 ms |
| GSAP | Shuffle | 16.7 | 16.8 | 33.4 | 0 |
| Motion | Replay | 16.7 | 16.8 | 116.6 | 1 次，77 ms |
| Motion | Shuffle | 16.7 | 16.8 | 50.1 | 0 |

读法：

- 三者的 p95 都在 16.8 ms，达到 33 ms 门槛。
- GSAP / Motion 的 Replay 各有一次 74 / 77 ms long task；CSS 没有。这个尖峰更可能来自首帧编排/GC，而不是每帧开销，但需要在真实页面复测，不能忽略。
- 不把“max 116 ms”当作稳定结论；它是 5 次里的单次离群值。

## 交互与清理

每个引擎都跑：

- 20 次连续 Replay（35 ms 间隔）。
- 20 次 Add → Remove 循环（45 ms 间隔）。
- 20 次 Shuffle（35 ms 间隔）。

结果三引擎一致：

- Replay 后：1 张引导卡、3 个任务、1 个印章，状态回到 `0 / 3 tasks`。
- Add/Remove 后：6 张城市卡，0 个 `data-leaving` 残留。
- Shuffle 后：6 张城市卡。
- DOM 节点数：基线 180，循环后 180；没有幽灵节点。
- 浏览器 console / pageerror：0。

这说明三套实现都能在连续打断下清理干净；CSS 需要更多 class/timeout 胶水，GSAP 用 timeline kill，Motion 用 controls.stop。

## 可访问性

- Lighthouse Accessibility：三页均为 **1.00**，无失败 audit。
- 键盘：按钮可 Tab 聚焦，焦点环为 2 px solid；Enter 能完成第一个任务。
- 任务按钮有 `aria-pressed`，状态行有 `aria-live`。
- reduced motion：三页在 `prefers-reduced-motion: reduce` 下都是最终态；运行中动画数为 0；完成任务后印章立即可见。

## 结构化评分

主观 1–5 分，用于把讨论落到维度上；不是自动指标。权重按 PoC 方案：功能契合 35%、体积性能 25%、动效质量 20%、维护/许可 10%、可访问性 10%。

| 维度 | CSS | GSAP | Motion |
|---|---:|---:|---:|
| 时间线编排 | 3 | 5 | 4 |
| 打断/清理 | 3 | 5 | 4 |
| 列表重排 | 3 | 4 | 4 |
| SVG 进度 | 4 | 5 | 4 |
| reduced motion | 5 | 5 | 5 |
| 代码可维护性 | 4 | 4 | 3 |
| **加权总分** | **4.1** | **4.3** | **4.0** |

分数不是精确测量：CSS 的 3 分是“能做，但多段编排会变成一堆 class 和 timeout”；GSAP 的 5 分是“timeline + kill + stagger 直接对应需求”；Motion 的 3 分是“API 可用，但 SVG 属性和控制句柄的类型/行为更绕”。

## 决策

预登记规则里，Motion 胜出的条件是“总分差距 ≤0.5 且体积小 ≥25%”。实际体积只小 3.9%，条件不成立；GSAP 也没有领先 0.5 分。按“能力是否覆盖未来 6 个月”做 tie-break：

1. **选 GSAP**：新手引导、城市卡、游戏 UI 这些多段编排直接用 timeline、stagger、SVG、kill；不再自己拼 class/timeout。
2. **CSS 保留**：按钮 hover、面板淡入、时钟数字这类单点微交互继续用 CSS，不因引入 GSAP 就全站重写。
3. **Motion 不引入**：它的 MIT 许可和较小体积是优点，但体积优势不足以抵消 API 绕行成本；未来若只需要极轻量的单点动画，可重新评估 `motion/mini`，不保留双引擎。
4. **首页地球不动**：`GlobeHome` 的 WebGL + rAF 继续自绘；GSAP 只服务 DOM/SVG UI，不接管球体。

### 许可证备注

GSAP 3.15.1 的许可证是 GreenSock Standard “no charge” license，不是 MIT。按 GSAP 官方说明，标准许可允许免费商用（含客户端站点），但若未来要做“把 GSAP 做成竞品动画编辑器”这类产品，需要单独评估。当前 World Clock 是终端站点，不涉及该限制；引入前在 ADR 里记录一次即可。

## 限制

- 只在 Chromium headless 测；WebKit / Firefox 未覆盖。真实 iOS / 微信仍走 N-03。
- Lighthouse 是 lab 页，不是生产首页；不能拿这组 LCP 直接承诺首页性能。
- 4× CPU 的 long task 有离群值；需要上生产页面后用真实设备复测。
- 评分是主观结构化评分，不是统计显著性结论。
- GSAP / Motion 只装在 lab 分支；main 未新增依赖。

## 下一步

- 等用户拍板：是否按“GSAP + CSS 微交互”进入 Phase 2。
- 拍板后写 `docs/decisions/0021-motion-engine.md`，记录许可证、加载边界（只在 `/play` 与引导交互懒加载）、禁止接管地球。
- 未拍板前不合并 `lab/motion-poc`，不把 `gsap` / `motion` 带进 main。

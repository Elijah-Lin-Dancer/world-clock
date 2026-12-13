# ADR 0021 — GSAP 作为编排型 UI 动效引擎，CSS 保留微交互

状态：已接受（2026-12-13）
关联：ADR 0019（球面视觉体系）、ADR 0020（英文默认语言）、`docs/labs/motion-poc-results.md`、PR #8

## 1. 背景

World Clock 的下一步同时要“实用工具”和“可玩性”：新手引导、每日挑战、时间侦探、城市卡堆叠都需要多段编排、重播、打断和 SVG 状态变化；按钮 hover、面板淡入、数字变化这类单点反馈则只需要 CSS。

动效引擎只服务 DOM/SVG UI，不接管首页 3D 地球。地球继续用自绘 WebGL + `requestAnimationFrame`，晨昏线、城市 pin 和相机运动不经过任何动效库。

候选只有两个：GSAP 与 Motion。PoC 在隔离的 `lab/motion-poc` 分支上，用同一套 DOM、状态机和时长 token 做了三页对比，结果见 PR #8。

## 2. 证据

构建产物体积，按页面入口 + 共享状态 chunk 计算：

| 版本 | 原始 | gzip | brotli |
|---|---:|---:|---:|
| CSS | 7,416 B | 3,119 B | 2,788 B |
| GSAP | 85,055 B | 33,508 B | 30,464 B |
| Motion | 86,956 B | 32,196 B | 29,445 B |

Motion 只比 GSAP 小 1,312 B gzip，约 3.9%；PoC 方案预登记的胜出条件是“至少小 25%”，没有达到。两者都在 60 KB gzip 门槛内。

Lighthouse mobile 5 次中位数：CSS 0.95、GSAP 0.96、Motion 0.94；三版 Accessibility 均为 1.00。4× CPU、5 次 ×2 场景的 p95 均为 16.8ms，满足 33ms 门槛；GSAP 与 Motion 各出现 1 次 Replay long task（74ms / 77ms），CSS 无。

20 次 Replay、20 次 Add→Remove、20 次 Shuffle 后，三版均为 1 张引导卡、3 个任务、1 个印章、6 张城市卡、0 个 `data-leaving` 残留；DOM 节点基线 180，循环后 180；console/pageerror 0。

## 3. 决策

- **GSAP 3.15.1 作为编排型 UI 动效引擎**，用于新手引导、`/play`、游戏 UI、城市卡堆叠这类需要 timeline、stagger、SVG 描边、重播打断和布局过渡的场景。
- **CSS 保留给微交互**：按钮 hover、焦点环、面板淡入、时钟数字变化、错误态抖动等单点反馈继续用 CSS，不因引入 GSAP 就全站重写。
- **Motion 不引入生产**。PoC 的体积优势不足以抵消 API 绕行成本；不保留双引擎。`lab/motion-poc` 分支作为实验记录保留，不合并进 `main`。
- **GSAP 不接管首页 3D 地球**。`GlobeHome` 的 WebGL + rAF 继续自绘；GSAP 只操作 DOM/SVG。
- **按路由懒加载**。GSAP 只在需要动效的路由动态 `import()`，不注册全局插件，不把 GSAP 放进全站共享首屏 chunk。
- **尊重 reduced motion**。`prefers-reduced-motion: reduce` 下直接到终态，不播放位移、缩放和旋转；动画不是唯一的状态表达。
- **首版只用 PoC 验证过的核心能力**：timeline、stagger、SVG draw、手写 FLIP。未测的插件不进入首版，避免体积和许可边界失控。

## 4. 许可与体积

GSAP 3.15.1 使用 GreenSock Standard “no charge” license，不是 MIT。按 GSAP 官方说明，标准许可允许免费用于包括商业终端站点在内的常规网站；若未来要把 GSAP 做成竞品动画编辑器或再分发其运行时，需要单独评估。World Clock 是终端站点，不涉及该限制。

生产分支只加入 `gsap`，不加入 `motion`。动效 chunk 的 gzip 预算沿用 PoC 的 60 KB 门槛；超过时优先拆路由或退回 CSS，不把整站拖进动效包。

## 5. 后果

- 新手引导和游戏 UI 可以用一条 timeline 完成进入、 stagger、进度描边、印章和重播，不需要自己拼 class/timeout。
- `main` 不新增 Motion 依赖；`lab/motion-poc` 保留为证据，PR #8 不合并。
- 首页地球的渲染路径不变；动效引擎的引入不会改变 WebGL 初始化、DPR 封顶或页面隐藏暂停逻辑。
- 需要一次许可证记录；不需要为 MIT 兼容性做额外处理。
- 后续若发现 GSAP 在低端机上的 long task 稳定复现，先在具体路由降级为 CSS/分段动画，不整体换引擎。

## 6. 被否掉的方案

- **只用 CSS**：单点微交互够用，但多段编排、重播打断、SVG 进度和列表 FLIP 需要大量手写状态机；PoC 已证明 CSS 版能跑，但维护成本高于收益。
- **Motion**：MIT 与小体积是优点，但只小 3.9%，没有达到 25% 的胜出条件；在时间线、重播和 SVG 上并不比 GSAP 更直接。
- **GSAP 接管 3D 地球**：地球是 WebGL 场景，GSAP 的 DOM/SVG 优势用不上；引入只会增加一层不必要的调度。
- **全站全局加载 GSAP**：工具页不应该为游戏动效付出首屏体积；按路由懒加载即可。

## 7. 后续

本 ADR 只记录选型，不改生产代码。进入 Phase 2 后，先做三件事：

1. 在 `apps/site` 增加按路由动态加载的 `lib/motion` 运行时，统一处理 reduced motion、清理和中断。
2. 用 GSAP 实现新手引导的首航清单，保持首页地球主位，不弹全屏遮罩。
3. 在 `/play` 的游戏 UI 中复用同一套运行时；工具页零游戏 JS。

每一步仍按阶段门单独验收，不连跑。

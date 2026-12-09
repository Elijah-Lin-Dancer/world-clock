# ADR 0003 · `tz-core` 接口契约

- **状态**：已接受（**接口冻结，改一次全站返工，慎改**）
- **日期**：2026-12-08
- **决策者**：项目所有者（授权「按你倾向来」）
- **影响段**：段 3（方案冻结）、M1 / M1.5 / M2 / P1 全部时区相关代码
- **上游约束**：`ACCEPTANCE.md` M1（粘贴文本）/ M2（96 条用例 0 错）/ M5（地球实时当地时间）；`02-总计划.md` 硬约束 1 与 3

## 背景

时区是这类项目唯一会算错并且**错得很隐蔽**的地方。项目已有三条硬约束：页面上不许算、数据不许手写偏移、地球与页面必须同源。但"同源"靠什么保证？靠接口。

本 ADR 只冻**契约**——类型、函数签名、错误表达方式、文本格式。**不写实现**。

## 决策 1 · 类型：用 brand 挡住「把偏移当时间戳」

```ts
export type Instant = number & { readonly __brand: 'Instant' }; // epoch 毫秒，恒为 UTC
export type ZoneId  = string & { readonly __brand: 'ZoneId' };  // IANA 名，如 'Asia/Shanghai'

export interface LocalDateTime {
  readonly year: number; readonly month: number; readonly day: number;
  readonly hour: number; readonly minute: number;               // 无秒：用户不关心秒
}
```

三条硬规矩：

1. **不用 `Date` 在模块间传递时刻**。`Date` 同时是"绝对时刻"和"本地表示"的载体，混用就是 bug 源头。字符串也不允许（`'2026-12-09'` 到底是北京的还是 UTC 的？）。
2. **`LocalDateTime` 不是时刻**，它没有时区，只能和 `ZoneId` 一起构成"某地某时刻"。禁止单独序列化后跨模块传。
3. `Instant` 的 brand 让 `zonedAt(zone, Date.now())` 这类**编译期报错**——这正是 `02-总计划.md` 里说的「最容易出的 bug 是类型错」的工程化对策。

对外接受宽松输入（`string` 也能传），内部立即收窄为 brand。

## 决策 2 · 不抛异常：所有边界情况显式返回

时区有两个必然出现的异常场景，**抛异常就等于让调用方漏处理**：

| 场景 | 何时发生 | 静默处理的后果 |
|---|---|---|
| **gap**（该本地时间不存在） | 春季前跳，如 02:00 → 03:00，`02:30` 从不出现 | 返回一个"看起来正常"的时间，比目标晚 1 小时，会议约错 |
| **ambiguous**（该本地时间出现两次） | 秋季回拨，`01:30` 出现两次 | 随便取一个，跨时区协作时两边理解不同 |

```ts
export type LocalResolution =
  | { kind: 'exact';     instant: Instant }
  | { kind: 'gap';       instant: Instant; skippedMinutes: number }        // 已前推到跳变后第一个有效时刻
  | { kind: 'ambiguous'; instants: readonly [Instant, Instant] };          // [较早, 较晚]

export function resolveLocal(zone: ZoneId | string, local: LocalDateTime): LocalResolution;
```

**规则**：`gap` 由 `tz-core` 前推并**必须**把 `kind` 一起返回，UI 要提示「02:30 不存在，已顺延到 03:30」；`ambiguous` **禁止**替用户选，UI 必须问。这条直接对应 M2 的反例清单。

## 决策 3 · 数据分层：tzdb 管地理，Intl 管偏移

这是本 ADR 里最需要解释的一条。

| 用途 | 用什么 | 为什么 |
|---|---|---|
| 城市 / 国家 / 坐标 / 时区别名 / 人口 | `@vvo/tzdb`（实测解包 **335,600 B**，零依赖） | 这是纯静态元数据，构建期即可固化；地球点位、国家页、搜索全依赖它 |
| UTC 偏移 / 夏令时规则 / 缩写 | **`Intl.DateTimeFormat`（经 luxon 封装）** | 浏览器与 Node 内建完整 IANA 数据，体积 0；自己实现 DST 规则是重造轮子，错一次死一片 |

**为什么不用 tzdb 算偏移**：tzdb 给的是时区定义与当前偏移快照，跨年、历史、未来规则仍要靠 tzdata 展开。自己展开 = 自己实现 `zdump`，收益为零、风险极高。

**代价（必须记住）**：`Intl` 的 tzdata 版本随运行时走——Node 22 与 Chrome、iPhone Safari 的 tzdata 可能不同版本，**同一用例在 CI 与真机理论上可能不一致**。缓解三条：

1. `tz-core` 导出 `TZDATA_VERSION` 常量（构建时把 Node 的 ICU/tzdata 版本写入），随构建产物输出，验收记录必须带上它 —— 让"环境不同"这件事**可追溯**而不是可疑
2. M2 的 96 条用例在 **CI（Node）里跑全量**，浏览器只跑 5 条冒烟；差异一旦出现，先怀疑 tzdata 版本而不是逻辑
3. 每次 Node 大版本升级，重跑全量用例并更新 `TZDATA_VERSION` 记录

`[待实测]` 城市元数据裁剪后的运行时体积：全量 335KB 不能进首屏，`tz-core` 只导出裁剪版（`zone / city / country / lat / lng / alias`），地球用 12–30 城的最小集。目标 ≤ 20KB gzip，装完实测回填。

## 决策 4 · 唯一时间源

```ts
export function nowInstant(): Instant;
```

**代码里除这一处外，禁止出现 `Date.now()` / `new Date()`。** 理由：没有可注入的时间源，任何"夏令时切换当天"的测试都只能靠改系统时钟，等于不能测。

## 决策 5 · 冻结的接口面

```ts
// ── 单点查询 ──────────────────────────────────────────────
export interface LocalTime {
  readonly zone: ZoneId;
  readonly instant: Instant;
  readonly local: LocalDateTime;
  readonly utcOffsetMinutes: number;
  readonly abbreviation: string;   // 'CST' / 'EDT' / '+0545'
  readonly isDST: boolean;
}

export function zonedAt(zone: ZoneId | string, at: Instant): LocalTime;

// ── 重叠工作时段 ──────────────────────────────────────────
export interface WorkHours { readonly startMinute: number; readonly endMinute: number } // 0..1439，同日
export interface OverlapQuery {
  readonly zones: readonly (ZoneId | string)[];
  readonly date: string;                  // 'YYYY-MM-DD'，以 anchorZone 的当地日期为准
  readonly anchorZone: ZoneId | string;
  readonly work: WorkHours;               // v1：所有 zone 同一时段
  readonly granularityMinutes?: 15 | 30 | 60;   // 默认 15，仅影响切分不对齐时的取整
}
export interface OverlapSlot {
  readonly start: Instant;
  readonly end: Instant;
  readonly minutes: number;
  readonly locals: readonly {
    readonly zone: ZoneId;
    readonly local: LocalDateTime;
    readonly inWorkHours: boolean;
    readonly dstAmbiguous: boolean;       // 该本地时刻落在回拨重复区间
  }[];
}
export function findOverlap(q: OverlapQuery): readonly OverlapSlot[];

// ── 人类可读文本（格式见决策 6）────────────────────────────
export function formatSlot(slot: OverlapSlot, opts: {
  readonly locale: 'zh' | 'en';
  readonly style: 'paste' | 'short' | 'full';
  readonly timeZoneLabel?: 'city' | 'country' | 'iana';
}): string;

// ── 元数据（供国家页、搜索、地球）──────────────────────────
export function listCities(): readonly CityMeta[];
export function searchCities(keyword: string, opts?: { locale?: 'zh' | 'en'; limit?: number }): readonly CityMeta[];

export const TZDATA_VERSION: string;
```

**四条使用规则**：

1. 页面、组件、地球**只能**调这些函数，不许 import `luxon` / `@vvo/tzdb` 直接用（ESLint 规则守）
2. `findOverlap` 返回空数组是**合法结果**，不是错误；UI 必须自己处理"没有完全重叠"的文案
3. `granularityMinutes` 只用于把交集对齐到整刻，**不得**用来做"每 15 分钟扫一遍"的近似计算（见决策 7）
4. `formatSlot` 是唯一允许生成"给人看的时间文本"的地方，UI 不许自己拼字符串

### `[2026-12-09 修订，见 ADR 0011]` 冻结的是「名字与签名」，不是「文件内部结构」

**冻结面的含义**：导出的**名字**与**签名**不动；内部实现怎么拆、放在哪个文件，不属于冻结面。

ADR 0011 决策 2.3 因此把 `findOverlap` 从 `index.ts` 搬到 `overlap.ts`、
把人类可读时间文本拆到 `range-text.ts` 与 `slot-text.ts`——
搬动的唯一动机是**让内容页不必背 309 条城市数据**（#035 刚消掉的 17 KB gzip）。

两条硬要求：

1. **导出的名字与签名一字不改**。取名靠注入（`ZoneNamer`），
   主入口注入「查城市表」、轻量调用方注入「用页面已有的名字」，
   于是同一份实现在两条入口下行为逐字相同（122 个既有测试全绿即证明）。
2. **不依赖城市表的实现不许碰城市表**。新拆出的模块只许依赖 `clock.ts` / `internal.ts` / `types.ts`。

### `[2026-12-09 追加，见 ADR 0011]` `firstInstantOf`：三态收敛策略的单一出口

决策 2 规定 `resolveLocal` 返回三态，其中 `ambiguous` 分支**没有** `.instant` 字段
（它有的是 `instants: [较早, 较晚]`）。调用方直接取 `.instant` 会拿到 `undefined`。

「二义时取较早的那一个」这条策略属于 tz-core（决策 7 的 `findOverlap` 内部就是这么做的），
但它**不是对外承诺的一部分**——决策 2 写的是「禁止替用户选，UI 必须问」，
所以**怎么收口是调用方的事**。于是策略在调用方各写了一遍，
而 `ClockApp` 那份还写错了（直接取 `.instant`）。

现在由 tz-core 统一导出（重入口与轻量入口都导出）：

```ts
export function firstInstantOf(resolution: LocalResolution): Instant;
```

- **只依赖 `LocalResolution`**，不带城市表 → 轻量入口也能导出，内容页不增体积
- 导出一个**新名字**不改任何既有名字与签名，冻结面依然成立
- 「那天 01:30 会走两遍」仍由 UI 单独告知用户（ADR 0010 决策 4），
  这里只负责把时刻定下来，不负责解释

## 决策 6 · 粘贴文本格式（直接服务 M1 判据）

M1 要求「复制出来的东西粘到微信里对方能看懂」。那么这个字符串就是**接口的一部分**，必须冻结，不能让每个页面自己拼。

`style: 'paste'` 的输出格式（zh）：

```
2026-12-09（周三）10:00–11:00 北京 / 11:00–12:00 东京（重叠 1 小时）
```

规则：

1. **必须含**：完整日期 + 星期 + 每地本地起止时间 + 城市名 + 重叠时长
2. 日期取 `anchorZone` 当地日期
3. 星期用目标 locale 的习惯（zh：周三；en：Wed）
4. 时长为 0 时不输出该槽（`findOverlap` 已过滤）
5. `'short'` 用于地球悬停提示（`10:00`），`'full'` 用于详情页（含 UTC 偏移与 DST 标记）
6. **禁止**输出裸时间（`10:00 / 11:00`）——这条写进 M1 反例，接口层面直接堵死
7. `[2026-12-09 修订，见 ADR 0010]` **跨日必须标出来**：对方城市常常落在锚点的前一天（决策 7 修订后不再是理论情况）。中文 `20:00–次日 05:00` / `次日 03:00–12:00`，英文 `20:00–05:00 (+1d)` / `03:00–12:00 (+1d)`

## 决策 7 · 重叠算法：精确区间求交，不做扫描

```
对每个 zone：
  resolveLocal(zone, {date, workStart}) → 起点（遇 gap 前推，遇 ambiguous 取较早并标 dstAmbiguous）
  resolveLocal(zone, {date, workEnd})   → 终点（同上）
  → 得到绝对区间 [start, end)
所有区间求交集 → 可能得到 0 个或多个片段（DST 跳变可把一段撕成两段）
按 granularity 向下对齐切分 → OverlapSlot[]
```

理由：扫描法（每 15 分钟判断是否都在工作时段）看起来更简单，但会**在 DST 跳变日给出偏移一整格的结果**，而且复杂度随粒度线性上升。区间求交是 O(n log n)，且天然处理"某地当天没有工作时段"（区间为空）。

`[2026-12-09 修订，见 ADR 0010]` 「所有时区用同一个日历日 `query.date`」这一条被推翻。差 18 小时的两个城市**不存在共同的日历日**（北京 12-09 上午正是檀香山 12-08 下午），硬套同一个日期会让北京 × 檀香山被判定为「永不重叠」，而实际每天有 3 小时可用窗口。

改为：**以锚点城市在 `query.date` 的工作窗口为绝对基准**，其余城市按绝对时间反推它覆盖的本地日历日（最多两天），再对各自的工作段�作段求交。仍然是精确区间求交，仍然不用扫描；区间求交可能返回多段。

`[待实测]` 一个真实边界：`Australia/Lord_Howe` 的半小时夏令时 + 用户设 9:00–18:00，交集可能不落在整刻上。验收时必测这条。

## 决策 8 · 明确不做（第一版）

| 不做 | 理由 | 何时再议 |
|---|---|---|
| 1970 年前的历史时区 | 用户查的是"现在几点"和"下周开会"，不是 1950 年上海 | 永不做 |
| 非公历日历（农历 / 伊斯兰历） | 与核心动作无关 | 永不做 |
| 地方平时（LMT，按经度算） | 只有天文用途 | 永不做 |
| 每地不同工作时段 | v1 统一时段已覆盖 90% 场景，加 per-zone 会让 UI 复杂度翻倍 | P1 立项时（`workPerZone`） |
| "没有完全重叠时找最接近窗口" | 是 P1 会议协调的核心卖点，v1 不预埋 | P1 |
| 时区变更订阅（某国改规则通知） | 依赖后端与定时任务 | P3 |
| 秒级精度 | 用户不关心，且会让文本变长 | 永不做 |

## 测试契约（M2 的 96 条用例怎么来）

| 函数 | 最少用例 | 必含 |
|---|---|---|
| `zonedAt` | 24 城 × 4 时刻 = 96 | 12 条难度时区全覆盖（见 `ACCEPTANCE.md` M2 表） |
| `resolveLocal` | 24 | gap 8 条、ambiguous 8 条、exact 8 条 |
| `findOverlap` | 12 | 完全重叠 / 部分重叠 / 零重叠 / 跨日 / DST 跳变日 / 半小时时区 |
| `formatSlot` | 8 | zh/en × paste/short/full 的关键组合 |
| `searchCities` | 6 | 中文名 / 英文名 / 拼音 / 别名 / 无结果 / 大小写 |

**用例数据必须从 tzdb 转换表生成，禁止手写偏移与手写切换日期**（硬约束 3）。用例文件进仓库，作为长期资产——v1.0 后它就是回归基线。

## 后果

**获得**
- 页面、地球、未来的 P1 共用一套计算，"两边显示不一样"这类 bug 从架构上不可能出现
- DST 边界被强制显式处理，M2 的反例清单在接口层就被堵住
- 粘贴文本格式统一，M1 的判据有唯一实现
- 可注入时间源，DST 切换日可写自动化测试

**代价**
1. 接口冻结，任何签名改动都要同步改页面 + 地球 + 测试，成本高（这是刻意的）
2. `Intl` 的 tzdata 版本差异是**已知不可完全消除**的，只能追溯不能保证（决策 3）
3. 裁剪城市数据要额外写一个生成脚本，多约 2 小时 `[估算]`

## 留白清单

| 项 | 何时定 |
|---|---|
| `CityMeta` 具体字段（是否含人口、国旗、别名数组） | M1 装完 tzdb 实测后 |
| 拼音搜索用哪个数据源 | M1 实现 `searchCities` 前 |
| 是否支持多时区国家（美国/澳洲/俄罗斯）选择子时区 | M2 做美国国家页时 |
| 时区缩写冲突（CST 有 3 个含义）如何呈现 | M2 做美国页时 |

## 何时重审

- Astro 或 luxon 升级导致 `Intl` 行为变化 → 重跑 96 条用例，红了就回滚依赖
- P1 需要 `workPerZone` → 加字段（向后兼容，不破契约）
- 出现"需要秒级精度"的真实需求 → 先质疑需求，再改契约

## 参考

- 上游：`ADR 0002 框架与目录结构`
- 验收依据：`docs/ACCEPTANCE.md` M1 / M2 / M5
- tzdb：<https://github.com/vvo/tzdb>
- Luxon 与时区：<https://moment.github.io/luxon/#/zones>

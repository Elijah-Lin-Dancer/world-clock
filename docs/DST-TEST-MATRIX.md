# DST 测试矩阵

**目的**：证明「会议时间不会因为夏令时静默错一小时」。不是只测纽约一年两次，而是把整日消失、非整点偏移、历史规则变更与未来规则都钉在测试里。

**被测接口**：`resolveLocal(zone, local)`（`packages/tz-core/src/clock.ts`）。三态返回 `exact` / `gap` / `ambiguous`，调用方必须显式处理；`firstInstantOf()` 才把二义收口成「取较早」。

**测试文件**：`packages/tz-core/test/dst-matrix.test.ts`（9 条）

```bash
pnpm --filter @world-clock/tz-core exec vitest run test/dst-matrix.test.ts
# 9 passed
```

## 矩阵

| # | 时区 | 墙上时间 | 类型 | 关键结果 | 这条防的是什么 |
|---|---|---|---|---|---|
| 1 | `America/New_York` | 2027-03-14 02:30 | `gap` | 缺口 60 分钟，回读 03:30，偏移 −240 | 春季前跳把不存在的 02:30 静默当成 03:30，会议少一小时 |
| 2 | `America/New_York` | 2027-11-07 01:30 | `ambiguous` | 两个时刻，相差 60 分钟 | 秋季回拨把同一墙上时间当成唯一解，会议早/晚一小时 |
| 3 | `Asia/Kathmandu` | 2026-12-15 12:00 | `exact` | +345 分钟（+5:45） | 只按整小时算偏移，尼泊尔差 15 分钟 |
| 4 | `Australia/Eucla` | 2026-12-15 12:00 | `exact` | +525 分钟（+8:45） | 同上，澳洲中西部 45 分偏移 |
| 5 | `Pacific/Chatham` | 2026-12-15 12:00 | `exact` | +825 分钟（+13:45），南半球夏令时 | 跨日界线 + 45 分偏移 + 南半球夏令时叠加 |
| 6 | `Australia/Lord_Howe` | 2027-04-04 01:45 | `ambiguous` | 两个时刻，只差 30 分钟 | 世界上少见的 30 分钟 DST 回拨 |
| 7 | `Asia/Shanghai` | 1988-07-01 12:00 | `exact` | +540 分钟（+9） | 中国 1986–1991 历史夏令时；把「中国没有 DST」写死会错 |
| 8 | `Europe/Moscow` | 2014-07-01 12:00 | `exact` | +240 分钟（+4） | 俄罗斯 2011/2014 永久偏移变更，历史日期不能套今天的规则 |
| 9 | `Pacific/Apia` | 2011-12-30 12:00 | `gap` | 整日不存在，缺口 1440 分钟，回读 12-31 12:00（+14） | 萨摩亚跳日界线；只处理 60 分钟缺口会崩 |

## 边界与已知限制

- **数据版本**：矩阵跑在 `@vvo/tzdb@2026f` 上。未来规则（2027 之后）可能被 IANA 修订，测试会随依赖升级暴露差异，不会静默漂移。
- **只测解析，不测 UI 文案**：`gap` / `ambiguous` 在会议页如何显示由 `apps/site/src/lib/meeting.ts` 与 `dst-note.ts` 负责；本矩阵锁定的是时间语义。
- **二义取较早是产品策略**：`firstInstantOf()` 对 `ambiguous` 取较早时刻，目的是「宁可早到，不晚到」。这是显式选择，不是默认值。
- **未覆盖**：依赖 ICU 的极端历史（1940 年代战时时间）未逐条建矩阵；`hard-zones.test.ts` 另有覆盖。

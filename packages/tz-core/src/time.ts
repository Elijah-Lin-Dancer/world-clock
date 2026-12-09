/**
 * 轻量入口：**只算时间，不带城市表**。
 *
 * 内容页（城市页 610 个）只需要「某时区现在几点」和「太阳在哪」，
 * 从包根 import 会把 309 条城市数据一起拉进产物（实测多 17 KB gzip）。
 *
 * 两条入口共享同一份实现 —— 不是复制粘贴的第二套逻辑，
 * 所以「首页 10:00、城市页 10:01」这种漂移不可能发生。
 *
 * **ADR 0011 决策 2.3 追加**：场景指南页要在客户端算「今天的两地重叠窗口」，
 * 这条路径不能经过 `cities.ts`，否则内容页会平白多背 17 KB。
 * 所以这里同时导出 `findOverlap` 与时间文本函数——
 * 它们的实现分别在 `./overlap` 与 `./range-text`，两个模块都不依赖城市表。
 *
 * **再追加 `firstInstantOf`**：`resolveLocal` 有三态（exact / gap / ambiguous），
 * 调用方必须自己收口成一个时刻，否则在 `ambiguous` 分支上取 `.instant` 会拿到
 * `undefined`（那个字段不存在）。收口策略是「二义取较早」，
 * 这条策略属于 tz-core，调用方各写一遍必然漂移，
 * 所以在轻量入口导出它——它只依赖 `LocalResolution`，不带城市表。
 */
export * from './types';
export {
  asInstant,
  asZoneId,
  firstInstantOf,
  nowInstant,
  zonedAt,
  resolveLocal,
} from './clock';
export { subsolarPoint, subsolarVector } from './solar';
export type { SubsolarPoint } from './solar';
export {
  sunTimes,
  sunAltitude,
  solarNoon,
  daylightPhase,
  SUNRISE_ALTITUDE_DEG,
} from './sun';
export type { SunTimes, SunDayKind, DaylightPhase } from './sun';
export { nextTransition } from './transitions';
export type { ZoneTransition } from './transitions';
export { findOverlap } from './overlap';
export {
  EN_DASH,
  dateText,
  dayDiff,
  durationText,
  hhmm,
  offsetText,
  pad2,
  timeRangeOnAxis,
  weekdayText,
} from './range-text';
export { formatGapCore, formatSlotCore, type SlotTextOptions, type ZoneNamer } from './slot-text';

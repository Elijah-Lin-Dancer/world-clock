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

/**
 * **ADR 0012 决策 3.5 追加**：时区页的客户端脚本要显示「当前偏移」与
 * 「与主要城市的时差」，这两个都要时区元数据。
 *
 * 时区元数据（`./zones`）**不依赖城市表**——它说的是「这个时区是什么」，
 * 不是「这个地方叫什么」。所以放在轻量入口里，
 * 时区页因此不必把 309 条城市数据（gzip 17.3 KB）拖进客户端脚本。
 *
 * 注意与重入口的 `zoneBySlug` 区分：
 * - `zoneBySlug`（重入口）：城市 slug → IANA 时区
 * - `zoneIdBySlug`（这里）：时区 slug → IANA 时区
 */
export { listZones, zoneById, zoneCountryName, type ZoneMeta } from './zones';
export {
  zoneSlug,
  zoneSlugOf,
  zoneIdBySlug,
  allZoneSlugs,
  zoneAliasTable,
  type ZoneSlugEntry,
} from './zone-slug';
export { ZONE_TZDB_VERSION } from './generated/zones';

/**
 * **ADR 0013 决策 3.2 追加**：国家页的「数据依据」要写 tzdb 版本号。
 *
 * 与 `ZONE_TZDB_VERSION` 同一个理由放在轻量入口：它是一个字符串常量，
 * 不带任何数据表。国家页的客户端脚本不需要它（版本号是构建期事实），
 * 但组件模板要用——放轻量入口可以让国家页不必 import 重入口。
 */
export { COUNTRY_TZDB_VERSION } from './generated/countries';

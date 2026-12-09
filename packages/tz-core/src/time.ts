/**
 * 轻量入口：**只算时间，不带城市表**。
 *
 * 内容页（城市页 610 个）只需要「某时区现在几点」和「太阳在哪」，
 * 从包根 import 会把 309 条城市数据一起拉进产物（实测多 17 KB gzip）。
 *
 * 两条入口共享同一份实现 —— 不是复制粘贴的第二套逻辑，
 * 所以「首页 10:00、城市页 10:01」这种漂移不可能发生。
 */
export * from './types';
export { asInstant, asZoneId, nowInstant, zonedAt, resolveLocal } from './clock';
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

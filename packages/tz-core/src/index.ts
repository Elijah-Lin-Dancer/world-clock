/**
 * `tz-core` 的公开接口（ADR 0003 决策 5，**已冻结**）。
 *
 * 页面、组件、地球**只能**从这里 import —— 不许直接摸 `luxon` / `@vvo/tzdb`（ADR 0003 规则 1）。
 * 这样「页面显示 10:00、地球显示 11:00」这类 bug 在架构上不可能发生。
 *
 * 本文件是**重入口**：带城市表（309 城，gzip 17.3 KB）。
 * 只需要算时间、不需要城市名的页面走 `@world-clock/tz-core/time`（轻量入口）。
 *
 * 冻结面说明：本文件的导出清单**与 ADR 0003 决策 5 一字不差**。
 * 内部实现可以重构（ADR 0011 决策 2.3 把 `findOverlap` 与文本函数拆到了别的模块），
 * 但导出的名字与签名不动 —— 冻结的是接口，不是文件的内部结构。
 */
import { cityByZone } from './cities';
import { formatGapCore, formatSlotCore } from './slot-text';
import type { FormatOptions, OverlapSlot, WorkSpan } from './types';

export * from './types';
/**
 * `firstInstantOf` 也在这里导出（ADR 0011 决策 2.3 追加）。
 *
 * `resolveLocal` 有三态（exact / gap / ambiguous），`ambiguous` 分支**没有**
 * `.instant` 字段——直接取会拿到 `undefined`。收口成「二义取较早」这条策略
 * 属于 tz-core（ADR 0003 决策 2 与决策 7），调用方各写一遍必然漂移。
 *
 * 导出它**不改变**冻结面的既有名字与签名，只新增一个名字；
 * 它只依赖 `LocalResolution`，不带城市表，所以轻量入口 `./time` 也导出它。
 */
export {
  asInstant,
  asZoneId,
  firstInstantOf,
  nowInstant,
  resolveLocal,
  zonedAt,
} from './clock';
export { CITY_TZDB_VERSION, FEATURED_ZONE_ORDER } from './generated/cities';
export { listCities, searchCities, cityByZone, countryDisplayName } from './cities';
/**
 * 属地 → 主权国的归属表（格陵兰属丹麦、中国港/澳/台冠中国）。
 * 国家页/时区页/城市页都靠它出显示名，测试也用它做「名单里不许有属地」的闸门。
 */
export { CHINA_REGIONS, SOVEREIGN_OF, sovereignCodeOf } from '../data/region-owner';
export { citySlug, citySlugOf, zoneBySlug, allCitySlugs, type CitySlugEntry } from './slug';
/**
 * 城市级条目（ADR 0017）。未加载 `./all-cities` 时只有 featured 309 条；
 * 城市页 / sitemap / 懒加载 picker 用 `@world-clock/tz-core/all-cities` 的同名导出。
 */
export {
  allCityEntries,
  cityEntryBySlug,
  registerExtraCityRows,
  slugOfCity,
  type CityEntry,
} from './slug';

/**
 * 时区元数据（ADR 0012 决策 3.5）。
 *
 * 与城市表**平行而非重复**：`cities` 回答「这个地方是哪个时区」，
 * `zones` 回答「这个时区是什么规则」。两者覆盖同一批时区，
 * 但页面主语不同（城市页讲地方，时区页讲规则）。
 *
 * 轻量入口 `./time` 也导出它——时区页的客户端脚本要显示当前偏移与时差，
 * 而时区元数据**不带城市表**，所以不会把 17 KB 的城市数据拖进内容页。
 */
export { listZones, zoneById, zoneCountryName, type ZoneMeta } from './zones';
/**
 * 时区页的 slug 推导。
 *
 * **注意 `zoneIdBySlug` 与既有 `zoneBySlug` 的区别**：
 * - `zoneBySlug`（来自 `./slug`，城市页）：城市 slug → IANA 时区，如 `tokyo` → `Asia/Tokyo`
 * - `zoneIdBySlug`（来自 `./zone-slug`，时区页）：时区 slug → IANA 时区，如 `asia-tokyo` → `Asia/Tokyo`
 *
 * 两个 slug 空间不同（一个按城市名，一个按 IANA 标识），映射到的都是 IANA 标识。
 * `zoneBySlug` 在 ADR 0003 决策 5 的冻结面里，不能改名，所以这里另起一个名字。
 */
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
 * 国家数据（ADR 0013 决策 3.2）。
 *
 * 与 `cities` / `zones` 平行而非重复：`countries` 回答「**这个国家**横跨几个时区、
 * 分别几点、跨区差多久」。三者的页面内容刻意不重叠。
 *
 * 这条旁路**不改动**既有两条主线（309 城 / 317 时区）的任何一行。
 */
export {
  listCountries,
  countryByCode,
  countryBySlug,
  countryZoneCount,
  countrySlugOf,
  countryCodeBySlug,
  allCountrySlugs,
  type CountryMeta,
  type CountryAnchor,
  type CountryCity,
  type CountrySlugEntry,
} from './countries';
export { countrySlug, resolveCountrySlug, COUNTRY_SLUG_OVERRIDES } from './country-slug';
export { COUNTRY_TZDB_VERSION } from './generated/countries';
export { subsolarPoint, subsolarVector, type SubsolarPoint } from './solar';
export {
  sunAltitude,
  sunTimes,
  solarNoon,
  daylightPhase,
  SUNRISE_ALTITUDE_DEG,
  type SunTimes,
  type SunDayKind,
  type DaylightPhase,
} from './sun';
export { nextTransition, type ZoneTransition } from './transitions';

/**
 * `findOverlap` 的实现已搬到 `./overlap`。
 *
 * 搬动的原因只有一个：它**不依赖城市表**，所以轻量入口 `./time` 也能导出它，
 * 场景指南页因此不必把 309 条城市数据（gzip 17.3 KB）拖进内容页的客户端脚本
 * （#035 刚消掉的那部分体积，见 ADR 0011 决策 2.3）。
 *
 * 公共接口**没有变**：这里仍然导出 `findOverlap`，签名与行为一字未改
 * （ADR 0003 决策 5 的冻结面保持有效）。
 */
export { findOverlap } from './overlap';

/**
 * tzdata 版本，写进验收记录使「环境不同」可追溯（ADR 0003 决策 3）。
 *
 * Node 暴露 `process.versions.tz`（如 `2025b`）；浏览器不暴露，回退为 `runtime`。
 * 因此「用例在 CI 与真机不一致」时，先比对这一行是不是同一个值。
 */
export const TZDATA_VERSION: string = (() => {
  const proc = (globalThis as { process?: { versions?: Record<string, string | undefined> } })
    .process;
  const v = proc?.versions?.tz;
  return typeof v === 'string' && v.length > 0 ? v : 'runtime';
})();

/**
 * 取展示名。
 *
 * 名字统一来自 `cities.ts`（与搜索、地球同一份数据），**不再维护第二份城市名字典** ——
 * 两份字典必然漂移，`formatSlot` 输出「北京」而搜索显示「Beijing」这种不一致会被用户当成 bug。
 */
function nameOf(zone: string, locale: 'zh' | 'en', kind: 'city' | 'country' | 'iana'): string {
  if (kind === 'iana') return zone;
  const meta = cityByZone(zone, { locale });
  if (!meta) return zone.split('/').pop()?.replace(/_/g, ' ') ?? zone;
  return kind === 'country' ? meta.country : meta.city;
}

/**
 * 把重叠区间渲染成可直接粘贴的文本（ADR 0003 决策 6，**格式已冻结**）。
 *
 * 实现搬到 `./slot-text`，因为那里的核心不依赖城市表，取名靠注入。
 * 这里负责把取名策略（城市 / 国家 / IANA 原名）注入进去 —— 行为与搬家前逐字相同。
 */
export function formatSlot(slot: OverlapSlot, options: FormatOptions): string {
  const { locale, timeZoneLabel, names } = options;
  const label = timeZoneLabel ?? 'city';
  return formatSlotCore(slot, options, (zone, index) =>
    names?.[index] ?? nameOf(zone, locale, label),
  );
}

/**
 * 工作时段完全不重叠时的可复制文本。
 *
 * 实现搬到 `./slot-text`（同 `formatSlot` 的理由），这里注入取名策略。
 */
export function formatGap(args: {
  readonly spans: readonly WorkSpan[];
  readonly awake: readonly OverlapSlot[];
  readonly options: GapFormatOptions;
}): string {
  const { locale, timeZoneLabel, names } = args.options;
  const label = timeZoneLabel ?? 'city';
  return formatGapCore(args, (zone, index) => names?.[index] ?? nameOf(zone, locale, label));
}

/**
 * `WorkSpan` 已迁到 `./types`（随 `export * from './types'` 一起导出）。
 * 公开面不变：以前从这里导出，现在仍然从这里导出，只是定义换了位置。
 */

export interface GapFormatOptions {
  readonly locale: 'zh' | 'en';
  readonly timeZoneLabel?: 'city' | 'country' | 'iana';
  /** 与 `FormatOptions.names` 同义：按 spans 顺序注入调用方确定的城市名 */
  readonly names?: readonly string[];
}

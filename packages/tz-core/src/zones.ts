/**
 * 时区检索 —— `listZones` / `zoneById` / `zoneAliasMap` 的实现。
 *
 * 与 `cities.ts` 是同一套思路的另一半：
 *
 * - `cities.ts` 回答「**这个地方**是哪个时区」（地理 → 时区）
 * - `zones.ts` 回答「**这个时区**是什么」（时区 → 规则、别名、覆盖范围）
 *
 * 两者覆盖同一批时区（309 城 ↔ 317 canonical），但主语不同，
 * 所以页面内容刻意不重叠（ADR 0012 决策 3.3）。
 *
 * 数据来自 `src/generated/zones.ts`（构建期由 `scripts/gen-zones.mjs` 从
 * `@vvo/tzdb` 的 `raw-time-zones.json` 合成，见该脚本头部说明）。
 *
 * **元数据里没有任何 UTC 偏移**（铁律 3）。偏移一律在运行时由 `Intl` 计算。
 */
import { ZONE_ROWS } from './generated/zones';
import type { ZoneId } from './types';

type Locale = 'zh' | 'en';

/**
 * 一个时区的元数据。
 *
 * 注意这里**没有** `offsetMinutes` 字段：偏移是「这个时刻的偏移」，
 * 有夏令时的时区一年里两个值，静态元数据存不下（铁律 3）。
 * 需要偏移时问 `zonedAt`。
 */
export interface ZoneMeta {
  readonly zone: ZoneId;
  /** 地理归属的大陆码（`AF`/`AN`/`AS`/`EU`/`NA`/`OC`/`SA`） */
  readonly continentCode: string;
  /**
   * ISO 3166-1 alpha-2 国家码。
   *
   * 无居民城市的南极科考站也归属 `AQ`（Antarctica）——
   * 实测 tzdb 给的就是 `AQ`，不是空串。所以这里不会为空。
   */
  readonly countryCode: string;
  /** 该时区此刻的缩写（`EST`/`JST`/`GMT`）——**构建期快照**，夏令时会变 */
  readonly abbreviation: string;
  /** 夏令时期间的缩写（`EDT`）；无夏令时为空串 */
  readonly dstAbbreviation: string;
  /** 该时区内的主要城市（tzdb 给出，按重要性排序） */
  readonly mainCities: readonly string[];
  /** 指向本时区的其他 IANA 标识（旧称 / POSIX 写法），见 ADR 0012 决策 3.2 */
  readonly aliases: readonly string[];
}

/**
 * `Intl.DisplayNames` 实例很贵，按 locale 缓存；缺失时回退国家码而不是崩。
 */
const regionNames = new Map<Locale, Intl.DisplayNames | null>();

function countryName(code: string, locale: Locale): string {
  if (code === '') return '';
  let dn = regionNames.get(locale);
  if (dn === undefined) {
    try {
      dn = new Intl.DisplayNames([locale === 'zh' ? 'zh-CN' : 'en'], {
        type: 'region',
        style: 'short',
      });
    } catch {
      dn = null;
    }
    regionNames.set(locale, dn);
  }
  try {
    return dn?.of(code) ?? code;
  } catch {
    return code;
  }
}

const zoneCache = new Map<Locale, readonly ZoneMeta[]>();
const byIdCache = new Map<string, ZoneMeta>();

function buildZone(row: (typeof ZONE_ROWS)[number]): ZoneMeta {
  const [zone, continentCode, countryCode, abbreviation, dstAbbreviation, mainCities, aliases] = row;
  const meta: ZoneMeta = {
    zone: zone as ZoneId,
    continentCode,
    countryCode,
    abbreviation,
    dstAbbreviation,
    mainCities: mainCities === '' ? [] : mainCities.split('|'),
    aliases: aliases === '' ? [] : aliases.split('|'),
  };
  byIdCache.set(zone, meta);
  return meta;
}

/**
 * 全部 canonical 时区，按标识排序。
 *
 * 排序用标识而不是「当前偏移」：偏移随时区变（DST），拿它排序会让
 * 页面顺序在两次构建之间变化——那会让搜索引擎以为这页天天在更新。
 * 标识是稳定的。
 */
export function listZones(options?: { locale?: Locale }): readonly ZoneMeta[] {
  const locale = options?.locale ?? 'zh';
  const hit = zoneCache.get(locale);
  if (hit) return hit;

  const built = ZONE_ROWS.map(buildZone);
  zoneCache.set(locale, built);
  return built;
}

/** 按标识取一个时区。取不到返回 undefined（调用方自行决定 404 还是跳过） */
export function zoneById(zone: string): ZoneMeta | undefined {
  const hit = byIdCache.get(zone);
  if (hit) return hit;
  // 缓存未建时先建（`listZones` 内部会填 `byIdCache`）
  listZones();
  return byIdCache.get(zone);
}

/** 时区的国家名（按 locale）。无国家归属时返回空串。 */
export function zoneCountryName(zone: string, locale: Locale): string {
  const meta = zoneById(zone);
  if (!meta) return '';
  return countryName(meta.countryCode, locale);
}

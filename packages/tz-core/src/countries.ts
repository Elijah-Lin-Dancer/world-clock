/**
 * 国家检索 —— `listCountries` / `countryByCode` / `countryBySlug` 的实现。
 *
 * 数据来自 `src/generated/countries.ts`（构建期由 `scripts/gen-countries.mjs`
 * 从 `@vvo/tzdb` × `city-timezones` × 人工资产合成，见该脚本头部说明）。
 *
 * 它回答的是**第三种主语**：
 *
 * | 模块 | 主语 | 独占内容 |
 * |---|---|---|
 * | `cities.ts` | **这个地方** | 日出日落、昼夜、邻居城市 |
 * | `zones.ts` | **这个时区** | 偏移规则、夏令时切换史、别名 |
 * | `countries.ts` | **这个国家** | 境内有几个时区、分别几点、跨区差多久 |
 *
 * 三者覆盖的时区高度重叠，但**页面内容刻意不重叠**（ADR 0013 决策 3.3）。
 * 这也是为什么国家数据是一条**旁路**而不是把 `cities.ts` 改造成多城市：
 * 改主线会牵动 slug、索引、地球点集、城市页路由五处（台账 #23 的判断，
 * 实测不成立，见 ADR 0013 第二节）。
 *
 * **元数据里没有任何 UTC 偏移**（铁律 3）。跨区时间差由调用方用
 * `zonedAt` 在运行时算——夏令时会让同一个国家的最大跨区差在冬天和夏天不同。
 */
import { COUNTRY_ROWS } from './generated/countries';
import { resolveCountrySlug } from './country-slug';
import type { ZoneId } from './types';

type Locale = 'zh' | 'en';

/** 一个国家页要用的全部数据。 */
export interface CountryMeta {
  /** ISO 3166-1 alpha-2 国家码（`CN`/`US`/…） */
  readonly countryCode: string;
  /** 国家英文名（tzdb 的 `countryName`） */
  readonly name: string;
  /** URL slug（`china`/`united-states`/…） */
  readonly slug: string;
  /** 国家名（按 locale 本地化） */
  readonly country: string;
  /** 境内全部 canonical 时区的标识，按标识排序 */
  readonly zones: readonly ZoneId[];
  /**
   * 每个时区的代表城市，与 `zones` **按位对齐**。
   *
   * 为什么要「按位对齐」而不是独立数组：两者的对应关系是一一对应的，
   * 分成两个数组就得在页面上按下标去配，配错了不会报错、只显示错城市。
   * 对齐之后，页面拿 `zones[i]` 就知道 `anchors[i]` 是谁。
   */
  readonly anchors: readonly CountryAnchor[];
  /** 主要城市（人口前列且有人工核对过的中文名） */
  readonly cities: readonly CountryCity[];
  /** 页面大时钟用的代表时区（人口最大城市所在的时区） */
  readonly primaryZone: ZoneId;
}

/** 某个时区的代表城市。 */
export interface CountryAnchor {
  /** 英文名 */
  readonly name: string;
  /** 中文名（人工核对过） */
  readonly zh: string;
  readonly lat: number;
  readonly lng: number;
  readonly population: number;
}

/** 国家页「主要城市」清单里的一座城市。 */
export interface CountryCity {
  readonly name: string;
  readonly zh: string;
  /** 该城市所在的时区（canonical IANA 标识） */
  readonly zone: ZoneId;
  readonly lat: number;
  readonly lng: number;
  readonly population: number;
}

/**
 * `Intl.DisplayNames` 实例很贵，按 locale 缓存；缺失时回退国家码而不是崩。
 */
const regionNames = new Map<Locale, Intl.DisplayNames | null>();

function localizedCountry(code: string, locale: Locale): string {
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

const listCache = new Map<Locale, readonly CountryMeta[]>();
const byCodeCache = new Map<string, CountryMeta>();
const bySlugCache = new Map<string, CountryMeta>();

function build(row: (typeof COUNTRY_ROWS)[number]): CountryMeta {
  const [countryCode, name, slug, primaryZone, zoneList, anchors, cities] = row;
  const meta: CountryMeta = {
    countryCode,
    name,
    slug,
    country: localizedCountry(countryCode, 'zh'),
    zones: zoneList.split('|') as ZoneId[],
    anchors: anchors.map(([anchorName, zh, lat, lng, population]) => ({
      name: anchorName,
      zh,
      lat,
      lng,
      population,
    })),
    cities: cities.map(([cityName, zh, zone, lat, lng, population]) => ({
      name: cityName,
      zh,
      zone: zone as ZoneId,
      lat,
      lng,
      population,
    })),
    primaryZone: primaryZone as ZoneId,
  };
  byCodeCache.set(countryCode, meta);
  bySlugCache.set(slug, meta);
  return meta;
}

/**
 * 全部国家，按时区数降序排列。
 *
 * **为什么按时区数排而不是按人口或字母**：
 * - 人口：口径是 `city-timezones` 的旧估算（ADR 0013 第四节），页面上不写人口数字，
 *   用它排序会让人以为那个顺序有权威性。
 * - 字母：读者来找的是「我这个国家怎么跨时区」，不是「C 开头的国家」。
 * - 时区数：信息量最大的排前面（俄罗斯 11 个、加拿大 12 个），一眼就知道哪个国家最复杂。
 *
 * 人口只用来**选哪 12 个国家**（生成期，见 ADR 0013 决策 3.1），不进页面。
 */
export function listCountries(options?: { locale?: Locale }): readonly CountryMeta[] {
  const locale = options?.locale ?? 'zh';
  const hit = listCache.get(locale);
  if (hit) return hit;

  const built = COUNTRY_ROWS.map(build).map((meta) => ({
    ...meta,
    country: localizedCountry(meta.countryCode, locale),
  }));
  const sorted = [...built].sort(
    (a, b) => b.zones.length - a.zones.length || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  );

  listCache.set(locale, sorted);
  return sorted;
}

/** 按国家码取一个国家。取不到返回 `undefined`（调用方自行决定 404 还是跳过）。 */
export function countryByCode(code: string): CountryMeta | undefined {
  const hit = byCodeCache.get(code);
  if (hit) return hit;
  listCountries();
  return byCodeCache.get(code);
}

/** 按 slug 取一个国家。取不到返回 `undefined`。 */
export function countryBySlug(slug: string): CountryMeta | undefined {
  const hit = bySlugCache.get(slug);
  if (hit) return hit;
  listCountries();
  return bySlugCache.get(slug);
}

/**
 * 该国境内时区数。
 *
 * 与 `zones.length` 相同，但独立导出是为了让页面代码读起来是
 * 「这个国家横跨几个时区」而不是「数组长度」——**语义在调用处就该清楚**。
 */
export function countryZoneCount(country: CountryMeta): number {
  return country.zones.length;
}

/* ── slug 索引 ────────────────────────────────────────────────── */

export interface CountrySlugEntry {
  readonly slug: string;
  readonly countryCode: string;
}

const slugIndex = new Map<string, string>();
const codeIndex = new Map<string, string>();
let slugEntries: readonly CountrySlugEntry[] = [];

/**
 * 建立 slug 索引。
 *
 * slug 的权威来源是 `generated/countries.ts`（生成期已用 `countrySlug()` 算好），
 * 这里只做**校验与索引**——不在运行时重新推导一遍 slug，
 * 否则两处规则一旦漂移，URL 就会指向一个不存在的页面。
 *
 * 顺带校验：产物里的 slug 必须等于用同一条规则现算的结果。
 * 这一步能在构建期抓住「生成脚本改了规则但产物没重跑」这种漂移。
 */
function buildSlugIndex(): void {
  if (slugEntries.length > 0) return;

  const toSlug = new Map<string, string>();
  const toCode = new Map<string, string>();
  const list: CountrySlugEntry[] = [];

  for (const row of COUNTRY_ROWS) {
    const [countryCode, name, slug] = row;
    const expected = resolveCountrySlug(countryCode, name);
    if (expected !== slug) {
      throw new Error(
        `国家 ${countryCode} 的 slug 与规则不符：产物是 "${slug}"，按 resolveCountrySlug("${countryCode}", "${name}") 应为 "${expected}"。` +
          ' 跑 `pnpm -F @world-clock/tz-core gen:countries` 重新生成。',
      );
    }
    const prev = toCode.get(slug);
    if (prev !== undefined && prev !== countryCode) {
      throw new Error(`国家 slug 冲突：${prev} 与 ${countryCode} 都推出 ${slug}`);
    }
    toSlug.set(countryCode, slug);
    toCode.set(slug, countryCode);
    list.push({ slug, countryCode });
  }

  slugIndex.clear();
  for (const [code, slug] of toSlug) slugIndex.set(code, slug);
  codeIndex.clear();
  for (const [slug, code] of toCode) codeIndex.set(slug, code);
  slugEntries = list;
}

/** 国家码 → slug。未知国家码返回 `undefined`。 */
export function countrySlugOf(countryCode: string): string | undefined {
  buildSlugIndex();
  return slugIndex.get(countryCode);
}

/** slug → 国家码。未知 slug 返回 `undefined`。 */
export function countryCodeBySlug(slug: string): string | undefined {
  buildSlugIndex();
  return codeIndex.get(slug);
}

/** 全部 slug（含国家码），供 sitemap 与静态路径生成使用。 */
export function allCountrySlugs(): readonly CountrySlugEntry[] {
  buildSlugIndex();
  return slugEntries;
}

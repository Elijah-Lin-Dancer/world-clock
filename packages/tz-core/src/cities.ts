/**
 * 城市检索 —— `listCities` / `searchCities` 的实现。
 *
 * 数据来自 `src/generated/cities.ts`（构建期由 `scripts/gen-cities.mjs` 从
 * `@vvo/tzdb` × `city-timezones` × 人工资产合成，见该脚本头部说明）。
 *
 * 三条设计取舍：
 *
 * 1. **国家名不在数据里**，改用 `Intl.DisplayNames` 现算。309 条国家名如果进产物约 +9 KB，
 *    而浏览器内置全部语言的国家名，体积为 0。
 *    **两种语言都用 `short`**：中文出「美国」而不是「美利坚合众国」，英文出「UK」而不是
 *    「United Kingdom」。原先英文用 long，结果「United Kingdom」在 1440 宽的卡片里换行，
 *    把整行撑高、城市名被挤成「Lon…」——短名是布局要求，不是口味问题。
 *
 * 2. **不返回裸数据**：`listCities` 返回的 `CityMeta` 里 `city`/`country` 已按 locale 解析好，
 *    页面拿到即可上屏，不需要再判断语言。`cityEn` 是稳定键，排序与埋点用。
 *
 * 3. **空关键词返回推荐城市**，不是全部 309 条。城市选择器一打开就该有内容可点，
 *    「先滚 300 条再找到北京」是 M1 的反例。
 */
import { CHINA_REGIONS, SOVEREIGN_OF } from '../data/region-owner';
import { CITY_ROWS, FEATURED_ZONE_ORDER } from './generated/cities';
import { citySlugOf, slugOfCity } from './slug';
import type { CityMeta } from './types';

type Locale = 'zh' | 'en';

/** featured 次序表：`FEATURED_ZONE_ORDER` 里的位置，越小越靠前。 */
const featuredRank = new Map<string, number>(
  FEATURED_ZONE_ORDER.map((zone, index) => [zone, index]),
);

/** `Intl.DisplayNames` 实例很贵，按 locale 缓存；缺失时回退国家码而不是崩。 */
const regionNames = new Map<Locale, Intl.DisplayNames | null>();

/** `Intl` 的原始地区名；不可用时回退代码本身。 */
function regionName(code: string, locale: Locale): string {
  let dn = regionNames.get(locale);
  if (dn === undefined) {
    try {
      dn = new Intl.DisplayNames([locale === 'zh' ? 'zh-CN' : 'en'], {
        type: 'region',
        // 必须 'long'：'short' 在英文下给的是 ISO 缩写（US、UK），
        // 页面上会出现「US」这种像国家码的东西。中文下两者完全一样，
        // 港/澳/台走 CHINA_REGIONS 覆盖，也不受 'long' 的「特别行政区」影响。
        style: 'long',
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

export function countryDisplayName(code: string, locale: Locale): string {
  if (code === '') return '';
  const cn = CHINA_REGIONS[code];
  if (cn) return locale === 'zh' ? cn.zh : cn.en;

  const sovereign = SOVEREIGN_OF[code];
  if (!sovereign) return regionName(code, locale);

  const base = regionName(sovereign, locale);
  const region = regionName(code, locale);
  return locale === 'zh' ? `${base}（${region}）` : `${base} (${region})`;
}

const listCache = new Map<Locale, readonly CityMeta[]>();

/**
 * 任意城市行 → CityMeta（featured 与扩展城共用同一构造，字段口径不漂移）。
 *
 * 入参是解包后的字段而不是裸 tuple：core 表 8 列（带别名）、扩展表 7 列（无别名），
 * 用对象承接让两种 tuple 在各自的 map 里解包，类型不用玩 union 花活。
 */
export interface CityRowLike {
  readonly zone: string;
  readonly cityEn: string;
  readonly countryCode: string;
  readonly lat: number;
  readonly lng: number;
  readonly population: number;
  readonly aliasesRaw: string;
  readonly zh: string;
}

export function cityMetaFromRow(row: CityRowLike, locale: Locale): CityMeta {
  const { zone, cityEn, countryCode, lat, lng, population, aliasesRaw, zh } = row;
  // slug 以城市为键（ADR 0017）：扩展城与 featured 城都按 zone+城市名查，
  // 不能用 citySlugOf(zone)——那会拿到 zone 代表城的 slug，扩展城会张冠李戴
  const slug = slugOfCity(zone, cityEn);
  if (!slug) throw new Error(`cityMetaFromRow: ${zone}/${cityEn} 没有 slug`);
  return {
    zone: zone as CityMeta['zone'],
    slug,
    city: locale === 'zh' && zh !== '' ? zh : cityEn,
    cityEn,
    country: countryDisplayName(countryCode, locale),
    countryCode,
    lat,
    lng,
    population,
    // 中文名同时进别名：英文界面下用中文搜索仍然要能命中（检索不分语言）
    aliases: [
      ...(aliasesRaw === '' ? [] : aliasesRaw.split('|')),
      ...(zh !== '' && zh !== cityEn ? [zh] : []),
    ],
    // featured 是**城市身份**不是 zone 身份（ADR 0017）：深圳与北京同 zone，
    // 北京是代表城、深圳是扩展城。判据 = 该城 slug 是否就是 zone 的代表 slug
    featured: slug === citySlugOf(zone),
  };
}
const indexCache = new Map<Locale, ReadonlyMap<string, CityMeta>>();

/**
 * 全量城市表，按 `FEATURED_ZONE_ORDER` 优先、人口降序。
 *
 * 结果缓存：一次会话里会调很多次（每次按键都搜），重复构造 309 个对象没有意义。
 */
export function listCities(options?: { locale?: Locale }): readonly CityMeta[] {
  const locale = options?.locale ?? 'zh';
  const hit = listCache.get(locale);
  if (hit) return hit;

  const built = CITY_ROWS.map((row): CityMeta => {
    const [zone, cityEn, countryCode, lat, lng, population, aliases, zh] = row;
    return cityMetaFromRow(
      { zone, cityEn, countryCode, lat, lng, population, aliasesRaw: aliases, zh },
      locale,
    );
  }).sort((a, b) => {
    const ra = featuredRank.get(a.zone) ?? Number.MAX_SAFE_INTEGER;
    const rb = featuredRank.get(b.zone) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return b.population - a.population;
  });

  listCache.set(locale, built);
  return built;
}

/**
 * 归一化：去重音（`São Paulo` → `sao paulo`）、去空白与常见分隔符、小写。
 *
 * 中文不做任何转换 —— 中文本来就没有大小写与重音。拼音搜索靠 `cityEn`（中国城市英文名就是拼音），
 * 因此「beijing」「Beijing」「BEIJING」都能命中，这也是 ADR 0003 里「拼音数据源」的答案：
 * **不需要额外数据源**，拼音已经在英文名列里。
 */
function fold(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s\-_/'.]/g, '');
}

/**
 * 打分：主字段（城市名/时区名）100 = 完全相同，80 = 前缀，55 = 词首，30 = 包含；
 * 别名字段整体降一档（92/70/50/25）——**同名真实城市必须赢 zone 群别名**
 * （ADR 0017：搜「深圳」要命中深圳市，而不是靠别名排在首位的北京代表城）。
 * 别名降权不影响无竞争场景：没有真实城市时别名照样排第一。
 */
function scoreOf(city: CityMeta, query: string): number {
  let best = 0;
  for (const field of [city.cityEn, city.city, city.zone]) {
    const value = fold(field);
    if (value === '') continue;
    if (value === query) best = Math.max(best, 100);
    else if (value.startsWith(query)) best = Math.max(best, 80);
    else if (value.includes(query)) {
      // 命中词首比命中词中更可能是用户想要的（搜 "york" 时 New York 优于 Yorkshire）
      const atWordStart = /[\s\-_/'.]/.test(field[field.length - value.length - 1] ?? '');
      best = Math.max(best, atWordStart ? 55 : 30);
    }
  }

  for (const field of city.aliases) {
    const value = fold(field);
    if (value === '') continue;
    if (value === query) best = Math.max(best, 92);
    else if (value.startsWith(query)) best = Math.max(best, 70);
    else if (value.includes(query)) {
      const atWordStart = /[\s\-_/'.]/.test(field[field.length - value.length - 1] ?? '');
      best = Math.max(best, atWordStart ? 50 : 25);
    }
  }

  return best;
}

/**
 * 搜索城市。
 *
 * - 空关键词 → 推荐城市（`featured` 顺序），供选择器打开时展示
 * - `limit` 默认 8：城市选择器最多显示一屏半，再多用户也不会看
 * - 排序：匹配分 → 是否推荐 → 人口。三者都相同则保持原序（稳定排序）
 */
export function searchCities(
  keyword: string,
  options?: { locale?: Locale; limit?: number },
): readonly CityMeta[] {
  return searchWithin(listCities(options), keyword, options);
}

/**
 * 在**给定城市集合**内搜索（ADR 0017）。
 *
 * `searchCities` 搜 core 表（309 代表城）；`all-cities` 入口把扩展城合并进集合后
 * 调同一个函数——打分与排序只有一份实现，两层搜索结果不可能漂移。
 */
export function searchWithin(
  metas: readonly CityMeta[],
  keyword: string,
  options?: { locale?: Locale; limit?: number },
): readonly CityMeta[] {
  const limit = options?.limit ?? 8;
  const all = metas;
  const query = fold(keyword.trim());

  if (query === '') {
    return all.filter((c) => c.featured).slice(0, limit);
  }

  const hits: { city: CityMeta; score: number }[] = [];
  for (const city of all) {
    const score = scoreOf(city, query);
    if (score > 0) hits.push({ city, score });
  }

  hits.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    const fa = featuredRank.get(a.city.zone) ?? Number.MAX_SAFE_INTEGER;
    const fb = featuredRank.get(b.city.zone) ?? Number.MAX_SAFE_INTEGER;
    if (fa !== fb) return fa - fb;
    return b.city.population - a.city.population;
  });

  return hits.slice(0, limit).map((h) => h.city);
}

/** 按 zone 精确取一条，供 `formatSlot` 取名与「URL 里带 zone 参数」等场景使用。 */
export function cityByZone(zone: string, options?: { locale?: Locale }): CityMeta | undefined {
  const locale = options?.locale ?? 'zh';
  let index = indexCache.get(locale);
  if (!index) {
    index = new Map(listCities({ locale }).map((c) => [c.zone as string, c]));
    indexCache.set(locale, index);
  }
  return index.get(zone);
}

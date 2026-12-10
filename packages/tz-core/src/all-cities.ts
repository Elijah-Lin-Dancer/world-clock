/**
 * 全量城市入口（ADR 0017）—— `@world-clock/tz-core/all-cities`。
 *
 * 与冻结的重入口 `.`（index.ts）的区别：**只有本模块会加载扩展城市表**。
 * 引用纪律：
 *
 * - **构建期代码**（城市页 getStaticPaths、sitemap、索引页）直接静态 import 本模块——
 *   构建期不占用户字节；
 * - **客户端脚本**只允许 `await import('@world-clock/tz-core/all-cities')`
 *   在 picker 首次打开后懒加载，**不许静态 import**——否则 15 KB 扩展表进首屏闭包。
 *
 * 首屏判据：ClockApp / ConverterApp / MeetingApp 的初始闭包只含 core 表（≤20 KB），
 * 由测试与 dist 引用图检查钉住。
 */
import { CITY_FULL_ROWS } from './generated/cities-full';
import { registerExtraCityRows, allCityEntries, cityEntryBySlug, citySlugOf, zoneBySlug, allCitySlugs } from './slug';
import { cityMetaFromRow, searchWithin, listCities } from './cities';
import type { CityMeta } from './types';

type Locale = 'zh' | 'en';

let registered = false;

function ensureRegistered(): void {
  if (registered) return;
  // 注册只发生一次；重复调用（HMR / 多入口）由 slug.ts 幂等处理
  registerExtraCityRows(
    CITY_FULL_ROWS.map((r) => ({
      zone: r[0],
      cityEn: r[1],
      countryCode: r[2],
      population: r[5],
    })),
  );
  registered = true;
}

const allCache = new Map<Locale, readonly CityMeta[]>();

/**
 * 全量城市表（featured 309 + 扩展城，当前 921 座），featured 优先、人口降序。
 *
 * 扩展城无别名列：中文名（若有）与英文名进 aliases 保证两语搜索都能命中。
 */
export function allCities(options?: { locale?: Locale }): readonly CityMeta[] {
  ensureRegistered();
  const locale = options?.locale ?? 'zh';
  const hit = allCache.get(locale);
  if (hit) return hit;

  const extended = CITY_FULL_ROWS.map(
    (row): CityMeta =>
      cityMetaFromRow(
        {
          zone: row[0],
          cityEn: row[1],
          countryCode: row[2],
          lat: row[3],
          lng: row[4],
          population: row[5],
          aliasesRaw: '',
          zh: row[6],
        },
        locale,
      ),
  ).sort((a, b) => b.population - a.population);
  // featured 段保持 listCities 的 FEATURED_ZONE_ORDER 次序（空关键词的默认列表依赖它），
  // 扩展城按人口降序追加在后面
  const merged = [...listCities({ locale }), ...extended];
  allCache.set(locale, merged);
  return merged;
}

/** 全量搜索：打分与排序复用 `searchWithin`，与 core 搜索只有一份实现 */
export function searchAllCities(
  keyword: string,
  options?: { locale?: Locale; limit?: number },
): readonly CityMeta[] {
  return searchWithin(allCities(options), keyword, options);
}

/** slug → CityMeta（featured 与扩展城统一入口），供 URL 状态还原与城市页装配 */
export function cityMetaBySlug(slug: string, options?: { locale?: Locale }): CityMeta | undefined {
  ensureRegistered();
  const entry = cityEntryBySlug(slug);
  if (!entry) return undefined;
  return allCities(options).find((c) => c.slug === slug);
}

/** core 检索的一站式转发：懒加载本模块的调用方不需要再引第二个入口 */
export { listCities, searchCities, cityByZone } from './cities';
export { CITY_TZDB_VERSION } from './generated/cities';
export { citySlugOf, zoneBySlug, allCitySlugs };

// 模块加载即注册扩展行：保证任何查询（包括只调 allCityEntries 的构建期调用）
// 都能看到全量城市，不依赖「先调过 allCities」的隐式时序
ensureRegistered();

/** 全部城市条目（slug + zone + 城市名），供静态路径与 sitemap 枚举 */
export { allCityEntries, cityEntryBySlug };

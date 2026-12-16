import { beforeAll, describe, expect, it } from 'vitest';
import {
  allCityEntries,
  allCitySlugs,
  cityEntryBySlug,
  cityMetaBySlug,
  allCities,
  cityByZone,
  citySlugOf,
  listCities,
  searchAllCities,
  searchCities,
  zoneBySlug,
} from '../src/all-cities';
import { CITY_FULL_ROWS } from '../src/generated/cities-full';
import { CITY_ROWS } from '../src/generated/cities';

/**
 * ADR 0017 城市粒度升级的核心不变量：
 *
 * 1. **featured 309 城 slug 冻结** —— 与 core 表（粒度升级前的唯一表）逐字一致，
 *    任何翻转都是 URL 断裂事故；
 * 2. **扩展城避让** —— 永不挤占 featured slug，全局唯一；
 * 3. **两层互补不重叠** —— core 与 full 没有同一座城；
 * 4. **搜索语义修复** —— 搜「深圳」命中的是深圳市，不再是被 zone 群顶上去的代表城。
 */

const FEATURED_COUNT = CITY_ROWS.length;

describe('扩展表（cities-full）静态约束', () => {
  it('规模在预期区间（pop≥50万 约 612，防御生成逻辑出错）', () => {
    expect(CITY_FULL_ROWS.length).toBeGreaterThanOrEqual(400);
    expect(CITY_FULL_ROWS.length).toBeLessThanOrEqual(900);
  });

  it('与 core 表按 zone+英文名互补，零重叠', () => {
    const coreKeys = new Set(CITY_ROWS.map((r) => `${r[0]}\u0000${r[1].toLowerCase()}`));
    const fullKeys = CITY_FULL_ROWS.map((r) => `${r[0]}\u0000${r[1].toLowerCase()}`);
    for (const k of fullKeys) expect(coreKeys.has(k)).toBe(false);
    expect(new Set(fullKeys).size).toBe(fullKeys.length);
  });

  it('扩展行无 UTC 偏移字段（铁律 3）', () => {
    for (const r of CITY_FULL_ROWS) {
      expect(r.length).toBe(7);
      expect(Number.isFinite(r[3])).toBe(true);
      expect(Number.isFinite(r[4])).toBe(true);
    }
  });
});

describe('slug：featured 冻结 + 扩展避让', () => {
  it(`featured ${FEATURED_COUNT} 城的 slug 与粒度升级前一致（抽样钉住 + 全量唯一）`, () => {
    // 抽样：这些 URL 已有外链与索引，任何改动都是断裂
    expect(citySlugOf('Asia/Tokyo')).toBe('tokyo');
    expect(citySlugOf('Asia/Shanghai')).toBe('beijing');
    expect(citySlugOf('Asia/Kolkata')).toBe('new-delhi');
    expect(citySlugOf('America/Santiago')).toBe('santiago'); // 圣地亚哥（智利）人口多拿干净地址
    // 全量：slug 唯一
    const entries = allCitySlugs();
    expect(new Set(entries.map((e) => e.slug)).size).toBe(entries.length);
  });

  it('注册扩展行后总量 = core + full，slug 仍全局唯一', () => {
    const entries = allCityEntries();
    expect(entries.length).toBe(CITY_ROWS.length + CITY_FULL_ROWS.length);
    expect(new Set(entries.map((e) => e.slug)).size).toBe(entries.length);
  });

  it('featured 城条目仍指向自己的 slug（避让不挤占）', () => {
    const entry = cityEntryBySlug('tokyo');
    expect(entry).toMatchObject({ slug: 'tokyo', zone: 'Asia/Tokyo', featured: true });
  });

  it('zone → slug → zone 可往返（含扩展城 slug）', () => {
    const entries = allCityEntries();
    for (const e of entries.slice(0, 50)) {
      expect(zoneBySlug(e.slug)).toBe(e.zone);
    }
  });

  it('同 zone 两座城拿到不同 slug（深圳不是北京）', () => {
    const shenzhen = cityMetaBySlug('shenzhen-cn');
    // 不管 slug 具体是什么，深圳必须存在且 zone 是 Asia/Shanghai、城市名含「深圳」
    const all = allCities();
    const hits = all.filter((c) => c.cityEn === 'Shenzhen' && c.zone === 'Asia/Shanghai');
    expect(hits.length).toBe(1);
    expect(hits[0]!.city).toBe('深圳');
    expect(hits[0]!.slug).not.toBe(cityByZone('Asia/Shanghai')!.slug);
    void shenzhen;
  });
});

describe('搜索：全量范围', () => {
  it('搜「深圳」命中华南的深圳市，而不是 zone 群代表城北京', () => {
    const hits = searchAllCities('深圳');
    expect(hits[0]!.cityEn).toBe('Shenzhen');
    expect(hits[0]!.city).toBe('深圳');
  });

  it('搜拼音 shenzhen 同样命中（中国城市英文名即拼音）', () => {
    expect(searchAllCities('shenzhen')[0]!.cityEn).toBe('Shenzhen');
  });

  it('搜大阪命中 Osaka（日本不再只有东京）', () => {
    const hits = searchAllCities('osaka');
    expect(hits.some((c) => c.cityEn === 'Osaka')).toBe(true);
  });

  it('featured 排名不变：空关键词返回 FEATURED_ZONE_ORDER 次序', () => {
    const featured = searchAllCities('').map((c) => c.cityEn);
    const fromCore = searchCities('').map((c) => c.cityEn);
    expect(featured.slice(0, 8)).toEqual(fromCore.slice(0, 8));
  });

  it('core 搜索（searchCities）行为不受扩展表影响', () => {
    const hits = searchCities('tokyo');
    expect(hits[0]!.cityEn).toBe('Tokyo');
    // core 表没有深圳这座城市，但 zone 群别名能命中北京代表城（S1 既有行为，不变）
    expect(searchCities('深圳')).toHaveLength(1);
    expect(searchCities('深圳')[0]!.cityEn).toBe('Beijing');
  });
});

describe('CityMeta 口径', () => {
  it('所有城市（含扩展）都带唯一 slug，且 cityMetaBySlug 可往返', () => {
    const all = allCities();
    expect(new Set(all.map((c) => c.slug)).size).toBe(all.length);
    const sample = all[all.length - 1]!;
    expect(cityMetaBySlug(sample.slug)!.cityEn).toBe(sample.cityEn);
  });

  it('listCities（core）的 CityMeta 现在带 slug 字段', () => {
    const tokyo = listCities().find((c) => c.cityEn === 'Tokyo')!;
    expect(tokyo.slug).toBe('tokyo');
  });
});

beforeAll(() => {
  // all-cities 模块加载时即注册扩展行；这里只是确保导入副作用已发生
  expect(CITY_FULL_ROWS.length).toBeGreaterThan(0);
});


describe('扩展城中文名（Phase 3 缺口修复）', () => {
  const cases = [
    ['mumbai', '孟买', 'Mumbai'],
    ['bengaluru', '班加罗尔', 'Bengaluru'],
    ['frankfurt', '法兰克福', 'Frankfurt'],
    ['cape-town', '开普敦', 'Cape Town'],
  ] as const;

  it('四座扩展城在中文 locale 显示通行中文名', () => {
    for (const [slug, zh, en] of cases) {
      expect(cityMetaBySlug(slug, { locale: 'zh' })?.city, slug).toBe(zh);
      expect(cityMetaBySlug(slug, { locale: 'en' })?.city, slug).toBe(en);
      expect(cityMetaBySlug(slug)?.cityEn, slug).toBe(en);
    }
  });

  it('中文名可被中文搜索命中', () => {
    for (const [slug, zh] of cases) {
      const hits = searchAllCities(zh);
      expect(hits.some((c) => c.slug === slug), `${zh} → ${slug}`).toBe(true);
    }
  });
});

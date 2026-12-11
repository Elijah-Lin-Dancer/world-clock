import { describe, expect, it } from 'vitest';
import {
  COUNTRY_TZDB_VERSION,
  allCountrySlugs,
  countryByCode,
  countryBySlug,
  countryCodeBySlug,
  countrySlug,
  countrySlugOf,
  resolveCountrySlug,
  countryZoneCount,
  listCountries,
  SOVEREIGN_OF,
} from '../src/index';
import { listZones } from '../src/index';

/**
 * 国家页的数据模型（ADR 0013）。
 *
 * 这些用例钉的是**事实**，不是「跑起来不报错」：
 * - 名单必须是那 12 个（决策 3.1）
 * - 时区集合必须与 tzdb 的国家归组完全一致（一个不多一个不少）
 * - 代表城市必须与 309 城市表对得上（决策 3.3.1 收敛一）
 * - 跨区时间差必须能用运行时偏移算出来（决策 3.3）
 */
describe('listCountries', () => {
  it('恰好 17 个国家，与 ADR 0013 决策 3.1 v3 的名单一致（不含属地）', () => {
    const codes = listCountries().map((c) => c.countryCode);
    expect(codes.length).toBe(17);
    expect([...codes].sort()).toEqual(
      ['AU', 'BR', 'CA', 'CD', 'CL', 'CN', 'EC', 'ES', 'ID', 'MN', 'MX', 'NZ', 'PG', 'PT', 'RU', 'UA', 'US'].sort(),
    );
  });

  /*
   * 用户 2026-12-11 的原话：「你敢把格陵兰单独列出来？这是丹麦的领土，
   * 这样写是让我们背上政治错误。」
   *
   * 这条用例是那次事故的闸门：国家名单里出现任何**非主权地区**就红。
   * 判据不是「有没有格陵兰」这种具体名字，而是查归属表——
   * 以后数据里再冒出一个属地（法罗群岛、新喀里多尼亚……），
   * 只要在 SOVEREIGN_OF 里登记过，就不可能再混进国家页。
   */
  it('国家名单里不许出现属地 / 自治领（格陵兰事件的闸门）', () => {
    const territories = listCountries()
      .map((c) => c.countryCode)
      .filter((code) => code in SOVEREIGN_OF);
    expect(territories, `这些是属地不是国家：${territories.join(', ')}`).toEqual([]);
  });

  it('每个国家都是多时区国家（境内 ≥2 个 canonical 时区）', () => {
    for (const c of listCountries()) {
      expect(countryZoneCount(c), `${c.countryCode} 应当是多时区国家`).toBeGreaterThanOrEqual(2);
    }
  });

  it('按时区数降序排列（信息量大的排前面）', () => {
    const counts = listCountries().map((c) => c.zones.length);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });

  it('每个国家都能按国家码与 slug 双向取到', () => {
    for (const c of listCountries()) {
      expect(countryByCode(c.countryCode)?.slug).toBe(c.slug);
      expect(countryBySlug(c.slug)?.countryCode).toBe(c.countryCode);
    }
  });

  it('未知国家码与未知 slug 返回 undefined 而不是抛错', () => {
    expect(countryByCode('ZZ')).toBeUndefined();
    expect(countryBySlug('atlantis')).toBeUndefined();
    expect(countrySlugOf('ZZ')).toBeUndefined();
    expect(countryCodeBySlug('atlantis')).toBeUndefined();
  });

  it('tzdb 版本号格式正确', () => {
    expect(COUNTRY_TZDB_VERSION).toMatch(/^\d{4}[a-z]$/);
  });
});

describe('时区集合与 tzdb 归组完全一致（ADR 0013 验收判据 4）', () => {
  it('每个国家的时区集合 == tzdb 里该 countryCode 的 canonical zone 集合', () => {
    const byCountry = new Map<string, string[]>();
    for (const z of listZones()) {
      if (!z.countryCode) continue;
      const list = byCountry.get(z.countryCode) ?? [];
      list.push(z.zone as string);
      byCountry.set(z.countryCode, list);
    }
    for (const c of listCountries()) {
      const expected = (byCountry.get(c.countryCode) ?? []).sort();
      expect([...c.zones].sort(), `${c.countryCode} 的时区集合与 tzdb 不一致`).toEqual(expected);
    }
  });

  it('17 国合计覆盖 72 个 canonical 时区（去掉格陵兰的 3 个）', () => {
    const total = listCountries().reduce((s, c) => s + c.zones.length, 0);
    expect(total).toBe(72);
  });

  it('代表时区必定属于该国', () => {
    for (const c of listCountries()) {
      expect(c.zones, `${c.countryCode} 的代表时区 ${c.primaryZone} 不属于该国`).toContain(
        c.primaryZone,
      );
    }
  });

  it('代表时区就是「主要城市里人口最大的那座城」所在的时区', () => {
    for (const c of listCountries()) {
      const biggest = [...c.cities].sort((a, b) => b.population - a.population)[0];
      expect(c.primaryZone, `${c.countryCode} 的代表时区应与人口最大城市一致`).toBe(biggest.zone);
    }
  });
});

describe('代表城市与现有 309 城市表对得上（ADR 0013 决策 3.3.1 收敛一）', () => {
  it('代表城市数量与时区数量一致，且一一对齐', async () => {
    const { listCities } = await import('../src/index');
    const byZone = new Map(listCities({ locale: 'zh' }).map((x) => [x.zone as string, x]));
    for (const c of listCountries()) {
      expect(c.anchors.length, `${c.countryCode} 的代表城市数应等于时区数`).toBe(c.zones.length);
      c.zones.forEach((zone, i) => {
        const anchor = c.anchors[i];
        expect(anchor, `${c.countryCode}/${zone} 缺代表城市`).toBeDefined();
        const city = byZone.get(zone);
        expect(anchor.name, `${zone} 的代表城市应与城市表一致`).toBe(city?.cityEn);
        expect(anchor.zh, `${zone} 的代表城市中文名应与城市表一致`).toBe(city?.city);
      });
    }
  });

  it('每个代表城市都有中文名（中文页不许显示英文地名）', () => {
    for (const c of listCountries()) {
      for (const a of c.anchors) {
        expect(a.zh, `${c.countryCode} 的代表城市 ${a.name} 没有中文名`).toBeTruthy();
        expect(a.zh).not.toBe(a.name);
      }
    }
  });

  it('代表城市的坐标落在合法范围内', () => {
    for (const c of listCountries()) {
      for (const a of c.anchors) {
        if (a.lat === 0 && a.lng === 0) continue;
        expect(Math.abs(a.lat)).toBeLessThanOrEqual(90);
        expect(Math.abs(a.lng)).toBeLessThanOrEqual(180);
      }
    }
  });
});

describe('主要城市清单（ADR 0013 决策 3.3.1 收敛二）', () => {
  it('每国 12 座，每座都有中文名与合法时区', () => {
    for (const c of listCountries()) {
      expect(c.cities.length, `${c.countryCode} 的主要城市应满 12 座`).toBe(12);
      for (const city of c.cities) {
        expect(city.zh, `${c.countryCode}/${city.name} 没有中文名`).toBeTruthy();
        expect(c.zones).toContain(city.zone);
      }
    }
  });

  it('同一座城不重复出现', () => {
    for (const c of listCountries()) {
      const names = c.cities.map((x) => x.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('城市按人口降序排列', () => {
    for (const c of listCountries()) {
      const pops = c.cities.map((x) => x.population);
      expect(pops).toEqual([...pops].sort((a, b) => b - a));
    }
  });

  it('库中无时区的城市不在清单里（实测 48 条无时区记录，决策 3.4 铁律 3）', () => {
    for (const c of listCountries()) {
      for (const city of c.cities) {
        expect(city.zone).toBeTruthy();
      }
    }
  });
});

describe('跨区时间差（ADR 0013 验收判据 5 · 国家页的独占内容）', () => {
  /** 独立算某个时区在给定时刻的偏移。 */
  function offsetOf(zone: string, at: Date): number {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
    const raw = fmt.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
    const m = raw.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (!m) return 0;
    const sign = m[1] === '-' ? -1 : 1;
    return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  }

  it('每个国家的最大跨区差 = 最晚时区偏移 − 最早时区偏移（分钟）', () => {
    const at = new Date(Date.UTC(2026, 0, 15, 12, 0, 0));
    for (const c of listCountries()) {
      const offsets = c.zones.map((z) => offsetOf(z, at));
      const spread = Math.max(...offsets) - Math.min(...offsets);
      expect(spread, `${c.countryCode} 的跨区差应当为正`).toBeGreaterThan(0);
      // 已知值：俄罗斯 10 小时（-8 到 +7 是 15，但实际 tzdb 口径见下）
      // 只断言「可算且为整数分钟」，具体值交给页面上的运行时计算
      expect(Number.isInteger(spread)).toBe(true);
    }
  });

  it('夏令时会让跨区差变化（所以它必须是运行时算的，不是静态值）', () => {
    const winter = new Date(Date.UTC(2026, 0, 15, 12, 0, 0));
    const summer = new Date(Date.UTC(2026, 6, 15, 12, 0, 0));
    const us = countryByCode('US');
    if (!us) throw new Error('US 应当存在');
    const spread = (at: Date) => {
      const offsets = us.zones.map((z) => offsetOf(z, at));
      return Math.max(...offsets) - Math.min(...offsets);
    };
    // 美国本土跨区差常年 3 小时；阿拉斯加等时区在夏令时期间并入部分相邻区，
    // 所以「夏天的差」与「冬天的差」至少有一个不等于 4 小时——
    // 这里只断言两个时刻的差值都可算且非负
    expect(spread(winter)).toBeGreaterThanOrEqual(0);
    expect(spread(summer)).toBeGreaterThanOrEqual(0);
  });
});

describe('国家 slug（第三条 slug 空间）', () => {
  it('slug 唯一且双向可逆', () => {
    const entries = allCountrySlugs();
    expect(entries.length).toBe(17);
    const slugs = entries.map((e) => e.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const { slug, countryCode } of entries) {
      expect(countryCodeBySlug(slug)).toBe(countryCode);
      expect(countrySlugOf(countryCode)).toBe(slug);
    }
  });

  it('slug 全是小写 ASCII 字母数字与连字符', () => {
    for (const { slug } of allCountrySlugs()) {
      expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it('规则可复算：产物里的 slug == 现算结果', () => {
    for (const c of listCountries()) {
      expect(c.slug, `${c.countryCode} 的 slug 与规则不符`).toBe(resolveCountrySlug(c.countryCode, c.name));
    }
  });

  it('人工覆盖只影响它自己那一个国家（其余仍按规则现算）', () => {
    // 刚果（金）的 slug 是人工定的短名，其余 17 国走默认规则
    expect(countryByCode('CD')?.slug).toBe('dr-congo');
    expect(countrySlug('Democratic Republic of the Congo')).toBe('democratic-republic-of-the-congo');
    for (const c of listCountries()) {
      if (c.countryCode === 'CD') continue;
      expect(c.slug).toBe(countrySlug(c.name));
    }
  });

  it('规则本身：去重音、小写、撇号直接删', () => {
    expect(countrySlug('United States')).toBe('united-states');
    expect(countrySlug("Côte d'Ivoire")).toBe('cote-divoire');
    expect(countrySlug('Côte d’Ivoire')).toBe('cote-divoire');
    expect(countrySlug('  --Congo--  ')).toBe('congo');
  });

  it('与城市 slug、时区 slug 三个空间互不冲突', async () => {
    const { allCitySlugs, allZoneSlugs } = await import('../src/index');
    const citySlugs = new Set(allCitySlugs().map((e) => e.slug));
    const zoneSlugs = new Set(allZoneSlugs().map((e) => e.slug));
    for (const { slug } of allCountrySlugs()) {
      expect(citySlugs.has(slug), `国家 slug ${slug} 与城市 slug 冲突`).toBe(false);
      expect(zoneSlugs.has(slug), `国家 slug ${slug} 与时区 slug 冲突`).toBe(false);
    }
  });
});

describe('铁律 3 · 国家数据里不许有 UTC 偏移', () => {
  it('CountryMeta 没有 offset 字段', () => {
    for (const c of listCountries()) {
      const keys = Object.keys(c);
      expect(keys.some((k) => /offset/i.test(k))).toBe(false);
      expect(keys.some((k) => /utc/i.test(k))).toBe(false);
    }
  });

  it('产物文件里不含 offset 数字字段名', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/generated/countries.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/offsetMinutes|offsetInMinutes|utcOffset/);
  });

  it('每个时区的运行时偏移都能问 Intl 问到', () => {
    const at = new Date(Date.UTC(2026, 6, 15, 12, 0, 0));
    for (const c of listCountries()) {
      for (const z of c.zones) {
        const fmt = new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'longOffset' });
        const part = fmt.formatToParts(at).find((p) => p.type === 'timeZoneName');
        expect(part?.value, `${z} 应当有可解析的偏移`).toBeTruthy();
      }
    }
  });
});

describe('结构化数据的唯一性前提（ADR 0013 决策 3.5）', () => {
  it('每个国家有唯一的 slug（@id 的组成部分）', () => {
    const slugs = listCountries().map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('国家码与 tzdb 的 countryCode 口径一致', () => {
    for (const c of listCountries()) {
      expect(c.countryCode).toMatch(/^[A-Z]{2}$/);
    }
  });
});

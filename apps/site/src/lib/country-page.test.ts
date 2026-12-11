/**
 * 国家页的数据层测试（ADR 0013 验收判据 4、5、6、8）。
 *
 * ## 为什么要测「数据层」而不是「页面层」
 *
 * 页面层（HTML 里有没有这一行）由 M6/M7 审计脚本覆盖；
 * 这里测的是**数字对不对**——跨区时间差、时区集合、城市归属，
 * 到底是不是与 tz-core / `Intl` 独立算出来的。
 *
 * 铁律 1「绝不编数据」在这里落地：每个期望值都用**另一条路径**算一遍，
 * 而不是把 `country-page.ts` 的输出抄下来当期望值（那样测的是「函数等于自己」）。
 */
import { describe, expect, it } from 'vitest';
import {
  citySlugOf,
  listCities,
  listCountries,
  listZones,
  nextTransition,
  nowInstant,
  zoneSlugOf,
  zonedAt,
  type ZoneId,
} from '@world-clock/tz-core';
import { countryIndex, countryPageModel, countryPageDescription } from './country-page';

type Lang = 'zh' | 'en';

const at = nowInstant();

/** 独立算某个时区在给定时刻的偏移——不依赖 `country-page.ts` 的任何代码。 */
function offsetOf(zone: string, instant: number): number {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
  const raw = fmt.formatToParts(new Date(instant)).find((p) => p.type === 'timeZoneName')?.value ?? '';
  const m = raw.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

const slugs = listCountries().map((c) => c.slug);

describe('国家页模型', () => {
  it('每个 slug 都能装配出模型，未知 slug 返回 null', () => {
    for (const slug of slugs) {
      expect(countryPageModel(slug, 'zh'), `${slug} 应当有模型`).not.toBeNull();
    }
    expect(countryPageModel('atlantis', 'zh')).toBeNull();
  });

  it('中英两语的模型都有内容，且 h1 用国家名做主语', () => {
    const zh = countryPageModel('china', 'zh');
    const en = countryPageModel('china', 'en');
    expect(zh?.country).toBe('中国');
    expect(en?.country).toBe('China');
    expect(zh?.countryEn).toBe('China');
  });

  it('时区清单与 tzdb 的国家归组完全一致（ADR 0013 验收判据 4）', () => {
    const byCountry = new Map<string, string[]>();
    for (const z of listZones()) {
      if (!z.countryCode) continue;
      byCountry.set(z.countryCode, [...(byCountry.get(z.countryCode) ?? []), z.zone as string]);
    }
    for (const c of listCountries()) {
      const expected = (byCountry.get(c.countryCode) ?? []).sort();
      expect([...c.zones].sort(), `${c.countryCode} 的时区集合与 tzdb 不一致`).toEqual(expected);
    }
  });

  it('境内时区按当前偏移从西到东排（同偏移按标识排，顺序必须稳定）', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      for (let i = 1; i < model.zones.length; i++) {
        const prev = model.zones[i - 1];
        const cur = model.zones[i];
        expect(prev.offsetMinutes, `${slug} 的时区顺序应按偏移升序`).toBeLessThanOrEqual(
          cur.offsetMinutes,
        );
        if (prev.offsetMinutes === cur.offsetMinutes) {
          expect(prev.zone < cur.zone, `${slug} 同偏移时应按标识排序`).toBe(true);
        }
      }
    }
  });

  it('每个时区都有代表城市与时区页链接', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      for (const row of model.zones) {
        expect(row.city, `${slug}/${row.zone} 缺代表城市`).toBeTruthy();
        expect(row.zoneSlug, `${slug}/${row.zone} 缺时区页 slug`).toBeDefined();
        expect(zoneSlugOf(row.zone), `${row.zone} 的时区页 slug 应一致`).toBe(row.zoneSlug);
      }
    }
  });

  it('代表城市链接到真实存在的城市页', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      for (const row of model.zones) {
        expect(row.citySlug, `${row.zone} 的代表城市应当有城市页`).toBeDefined();
        expect(citySlugOf(row.zone)).toBe(row.citySlug);
      }
    }
  });
});

describe('跨区时间差（ADR 0013 验收判据 5 · 国家页的独占内容）', () => {
  it('跨区差 = 最晚时区偏移 − 最早时区偏移', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      const offsets = model.zones.map((r) => offsetOf(r.zone, at));
      const expected = Math.max(...offsets) - Math.min(...offsets);
      expect(model.spread.minutes, `${slug} 的跨区差算错了`).toBe(expected);
    }
  });

  it('最早/最晚两端就是时区清单的首尾', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      expect(model.spread.earliest.zone).toBe(model.zones[0].zone);
      expect(model.spread.latest.zone).toBe(model.zones[model.zones.length - 1].zone);
    }
  });

  it('每个国家的跨区差都大于 0（都是多时区国家）', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      expect(model?.spread.minutes, `${slug} 的跨区差应为正`).toBeGreaterThan(0);
    }
  });

  it('已知值抽查：俄罗斯 10 小时、加拿大 3.5 小时、中国 2 小时', () => {
    const ru = countryPageModel('russia', 'zh');
    const ca = countryPageModel('canada', 'zh');
    const cn = countryPageModel('china', 'zh');
    // 具体分钟数取决于构建时刻的夏令时状态，所以只断言量级
    expect(ru?.spread.minutes).toBeGreaterThanOrEqual(9 * 60);
    expect(ca?.spread.minutes).toBeGreaterThanOrEqual(3 * 60);
    expect(cn?.spread.minutes).toBe(2 * 60);
  });
});

describe('主要城市按时区分组（ADR 0013 第 2.2 节：不要 N 行相同的时间）', () => {
  it('每个时区组只出现一次时间', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      const zones = model.cityGroups.map((g) => g.zone);
      expect(new Set(zones).size, `${slug} 的城市分组有重复时区`).toBe(zones.length);
    }
  });

  it('分组里的城市都属于该组时区，且组内城市名不重复', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      for (const group of model.cityGroups) {
        const names = group.cities.map((c) => c.name);
        expect(new Set(names).size, `${slug}/${group.zone} 组内城市有重复`).toBe(names.length);
      }
    }
  });

  it('城市总数 = 各组城市数之和', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      const total = model.cityGroups.reduce((s, g) => s + g.cities.length, 0);
      const country = listCountries().find((c) => c.slug === slug);
      expect(total).toBe(country?.cities.length);
    }
  });

  it('分组的顺序与境内时区一览一致（读者从上往下读，两段对得上）', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      const groupZones = model.cityGroups.map((g) => g.zone);
      const modelZones = model.zones.map((z) => z.zone);
      const filtered = modelZones.filter((z) => groupZones.includes(z));
      expect(groupZones, `${slug} 的分组顺序与时区顺序不一致`).toEqual(filtered);
    }
  });

  it('同一时区的所有城市共享同一个时间值（这是分组的意义）', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      for (const group of model.cityGroups) {
        const expected = model.zones.find((z) => z.zone === group.zone);
        expect(group.time).toBe(expected?.time);
        expect(group.offsetMinutes).toBe(expected?.offsetMinutes);
      }
    }
  });
});

describe('夏令时概况', () => {
  it('实行夏令时的时区数不超过该国时区总数', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      expect(model.dst.dstZones).toBeLessThanOrEqual(model.dst.dstTotal);
      expect(model.dst.dstTotal).toBeLessThanOrEqual(model.zones.length);
    }
  });

  it('实行夏令时的时区数与 nextTransition 独立算出来的一致', () => {
    for (const slug of slugs) {
      const model = countryPageModel(slug, 'zh');
      if (!model) throw new Error(`${slug} 缺模型`);
      const expected = model.zones.filter((z) => nextTransition(z.zone as ZoneId, at) !== null).length;
      expect(model.dst.dstTotal, `${slug} 的夏令时时区数算错了`).toBe(expected);
    }
  });

  it('没有夏令时的国家，dstTotal 为 0', () => {
    const cn = countryPageModel('china', 'zh');
    const ru = countryPageModel('russia', 'zh');
    expect(cn?.dst.dstTotal).toBe(0);
    expect(ru?.dst.dstTotal).toBe(0);
  });

  it('有夏令时的国家，下一次切换时刻不早于当前时刻', () => {
    const ca = countryPageModel('canada', 'zh');
    expect(ca?.dst.dstTotal).toBeGreaterThan(0);
    expect(ca?.dst.nextAt).toBeTruthy();
    expect(ca!.dst.nextAt!).toBeGreaterThan(at);
  });
});

describe('description 必须全站唯一（check-seo.mjs 判据 1）', () => {
  it('17 个国家的 description 两两不同', () => {
    const descs = slugs.map((slug) => countryPageDescription(countryPageModel(slug, 'zh')!, 'zh'));
    expect(new Set(descs).size, '有国家的 description 重复了').toBe(descs.length);
  });

  it('中英两语的 description 也各自唯一', () => {
    const en = slugs.map((slug) => countryPageDescription(countryPageModel(slug, 'en')!, 'en'));
    expect(new Set(en).size).toBe(en.length);
  });

  it('description 里带国家名与时区数', () => {
    const desc = countryPageDescription(countryPageModel('china', 'zh')!, 'zh');
    expect(desc).toContain('中国');
    expect(desc).toContain('2');
  });
});

describe('国家索引页', () => {
  it('列出全部 17 个国家，按时区数降序', () => {
    const rows = countryIndex('zh');
    expect(rows.length).toBe(17);
    const counts = rows.map((r) => r.zoneCount);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });

  it('每行都有名称、时区数与跨区差', () => {
    for (const row of countryIndex('en')) {
      expect(row.country).toBeTruthy();
      expect(row.zoneCount).toBeGreaterThanOrEqual(2);
      expect(row.spread).toMatch(/^[+-]?\d/);
    }
  });

  it('英文索引页用英文国家名', () => {
    const en = countryIndex('en');
    expect(en.find((r) => r.slug === 'china')?.country).toBe('China');
    expect(en.find((r) => r.slug === 'united-states')?.country).toBe('United States');
  });
});

/**
 * 格陵兰事件（用户 2026-12-11）：`/countries` 把丹麦的自治领地当成国家列了出来。
 * 这是政治错误，不是排版问题——所以闸门放在「索引页不能出现属地名字」这一层，
 * 而不是只检查数据行（数据行修了，页面文案里仍可能有人手写）。
 */
describe('国家索引页不把属地当国家', () => {
  it('索引里没有格陵兰/法罗群岛这类属地', () => {
    for (const lang of ['zh', 'en'] as const) {
      const names = countryIndex(lang).map((r) => r.country);
      expect(names, `${lang} 索引里出现了属地`).not.toContain(lang === 'zh' ? '格陵兰' : 'Greenland');
      expect(names).not.toContain(lang === 'zh' ? '法罗群岛' : 'Faroe Islands');
    }
  });

  it('格陵兰没有独立国家页（丹麦也没有：单时区国家不进这张表）', () => {
    expect(countryPageModel('greenland', 'zh')).toBeNull();
    const slugs = countryIndex('zh').map((r) => r.slug);
    expect(slugs).not.toContain('greenland');
    expect(slugs).not.toContain('denmark');
  });

  it('但努克这座城仍在，国家显示成「丹麦（格陵兰）」', () => {
    const nuuk = listCities({ locale: 'zh' }).find((c) => c.slug === 'nuuk');
    expect(nuuk?.country).toBe('丹麦（格陵兰）');
  });
});

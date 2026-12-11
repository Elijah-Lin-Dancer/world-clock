import { describe, expect, it } from 'vitest';
import {
  CITY_TZDB_VERSION,
  cityByZone,
  countryDisplayName,
  listCities,
  searchCities,
} from '../src/index';

describe('listCities', () => {
  it('数量与 tzdb 口径一致（317 zone 扣掉 8 个南极站点）', () => {
    expect(listCities().length).toBe(309);
  });

  it('每条都有可用坐标，且不出现 NaN', () => {
    for (const c of listCities()) {
      expect(Number.isFinite(c.lat)).toBe(true);
      expect(Number.isFinite(c.lng)).toBe(true);
      expect(Math.abs(c.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(c.lng)).toBeLessThanOrEqual(180);
    }
  });

  it('默认 locale 是中文，zh 下城市名与国家名都已本地化', () => {
    const beijing = cityByZone('Asia/Shanghai');
    expect(beijing?.city).toBe('北京');
    expect(beijing?.country).toBe('中国');
  });

  it('en 下展示英文名，nameOf 与搜索同源', () => {
    const beijing = cityByZone('Asia/Shanghai', { locale: 'en' });
    expect(beijing?.city).toBe('Beijing');
    expect(beijing?.country).toBe('China');
  });

  it('featured 城市排在最前，且第一个是北京（默认 anchor）', () => {
    const list = listCities();
    expect(list[0]?.zone).toBe('Asia/Shanghai');
    expect(list.filter((c) => c.featured).length).toBeGreaterThanOrEqual(12);
  });

  it('tzdb 版本号是四位数年份 + 字母，可写进验收记录', () => {
    expect(CITY_TZDB_VERSION).toMatch(/^\d{4}[a-z]$/);
  });
});

describe('searchCities · ADR 0003 要求的 6 类用例', () => {
  const zones = (kw: string) => searchCities(kw).map((c) => c.zone as string);

  it('中文名：「北京」命中中国时区', () => {
    expect(zones('北京')[0]).toBe('Asia/Shanghai');
  });

  it('英文名：「beijing」同样命中（中国城市英文名即拼音）', () => {
    expect(zones('beijing')[0]).toBe('Asia/Shanghai');
  });

  it('拼音 / 别名：「shanghai」命中的是北京那条（同城群）', () => {
    const hit = searchCities('shanghai')[0];
    expect(hit?.zone).toBe('Asia/Shanghai');
    expect(hit?.city).toBe('北京');
  });

  it('中文别名：搜「广州」出得来，展示的仍是代表城市', () => {
    const hit = searchCities('广州')[0];
    expect(hit?.zone).toBe('Asia/Shanghai');
    expect(hit?.city).toBe('北京');
  });

  it('大小写不敏感：「NEW YORK」「New York」「new york」结果一致', () => {
    expect(zones('NEW YORK')).toEqual(zones('New York'));
    expect(zones('new york')[0]).toBe('America/New_York');
  });

  it('无结果返回空数组，不是错误', () => {
    expect(searchCities('zzzzzz')).toEqual([]);
  });
});

describe('searchCities · 边界与排序', () => {
  it('空关键词返回推荐城市，不返回 309 条', () => {
    const list = searchCities('');
    expect(list.length).toBe(8);
    expect(list.every((c) => c.featured)).toBe(true);
    expect(list[0]?.zone).toBe('Asia/Shanghai');
  });

  it('limit 生效，默认 8', () => {
    expect(searchCities('a').length).toBeLessThanOrEqual(8);
    expect(searchCities('a', { limit: 3 }).length).toBeLessThanOrEqual(3);
  });

  it('变音符号双向折叠：「sao paulo」「São Paulo」都能命中', () => {
    expect(searchCities('sao paulo')[0]?.zone).toBe('America/Sao_Paulo');
    expect(searchCities('São Paulo')[0]?.zone).toBe('America/Sao_Paulo');
  });

  it('输入 IANA 名也能命中', () => {
    expect(searchCities('asia/tokyo')[0]?.zone).toBe('Asia/Tokyo');
  });

  it('完全匹配优先于前缀匹配（「paris」不能被 Paris 之外的条目挤掉）', () => {
    expect(searchCities('paris')[0]?.zone).toBe('Europe/Paris');
  });

  it('en locale 下搜中文名仍有结果（检索不分语言）', () => {
    expect(searchCities('东京', { locale: 'en' })[0]?.zone).toBe('Asia/Tokyo');
  });

  it('搜索结果里城市名遵循请求的 locale', () => {
    expect(searchCities('tokyo', { locale: 'zh' })[0]?.city).toBe('东京');
    expect(searchCities('tokyo', { locale: 'en' })[0]?.city).toBe('Tokyo');
  });
});


describe('searchCities · S1 判据：拼音与常用缩写（SEARCH_ALIASES）', () => {
  const zones = (kw: string) => searchCities(kw).map((c) => c.zone as string);

  it('拼音：niuyue → 纽约、dongjing → 东京、lundun → 伦敦', () => {
    expect(zones('niuyue')[0]).toBe('America/New_York');
    expect(zones('dongjing')[0]).toBe('Asia/Tokyo');
    expect(zones('lundun')[0]).toBe('Europe/London');
  });

  it('拼音：xianggang → 香港、xini → 悉尼、dibai → 迪拜', () => {
    expect(zones('xianggang')[0]).toBe('Asia/Hong_Kong');
    expect(zones('xini')[0]).toBe('Australia/Sydney');
    expect(zones('dibai')[0]).toBe('Asia/Dubai');
  });

  it('缩写：NYC / LA / SF / HK 命中对应城市，且歧义项排不出头', () => {
    expect(zones('NYC')[0]).toBe('America/New_York');
    expect(zones('LA')[0]).toBe('America/Los_Angeles');
    // 「LA」先前被 Lagos 的词首命中抢走（55 分）；别名全等 100 分后 Lagos 只能排后面
    expect(zones('SF')[0]).toBe('America/Los_Angeles');
    expect(zones('HK')[0]).toBe('Asia/Hong_Kong');
  });

  it('缩写大小写不敏感：nyc / la / hk 同样命中', () => {
    expect(zones('nyc')[0]).toBe('America/New_York');
    expect(zones('la')[0]).toBe('America/Los_Angeles');
    expect(zones('hk')[0]).toBe('Asia/Hong_Kong');
  });

  it('手写别名不再被截断：上海群的「佛山」「无锡」「宁波」（原排 8 条之外）搜得到', () => {
    expect(zones('佛山')[0]).toBe('Asia/Shanghai');
    expect(zones('无锡')[0]).toBe('Asia/Shanghai');
    expect(zones('宁波')[0]).toBe('Asia/Shanghai');
  });
});

describe('cityByZone', () => {
  it('存在时返回元数据，不存在返回 undefined 而不是抛错', () => {
    expect(cityByZone('Asia/Tokyo')?.city).toBe('东京');
    expect(cityByZone('Mars/Olympus_Mons')).toBeUndefined();
  });

  it('南极站点按决策排除，不在地球上画假点', () => {
    expect(cityByZone('Antarctica/McMurdo')).toBeUndefined();
  });
});

/**
 * 国家/地区显示名（格陵兰事件）。
 *
 * 用户 2026-12-11：「你把格陵兰单独列出来了？这是丹麦的领土，这样写是让我们
 * 背上政治错误。」起因是 `Intl.DisplayNames` 只查「地区码 → 当地叫法」，
 * 它不判断主权：GL → 「格陵兰」、HK → 「香港」，直接上屏就是把属地和中国的
 * 特别行政区写成了国家。
 *
 * 这两组用例钉死两条规则：
 *   1. 中国的港/澳/台冠「中国」且**不套括号**（中国香港，不是 中国（香港））；
 *   2. 其余属地写成「主权国（地区）」——格陵兰写成 丹麦（格陵兰），
 *      读者一眼能看出它不是国家。
 */
describe('countryDisplayName（属地不当作国家）', () => {
  it('格陵兰显示为「丹麦（格陵兰）」，不是「格陵兰」', () => {
    expect(countryDisplayName('GL', 'zh')).toBe('丹麦（格陵兰）');
    expect(countryDisplayName('GL', 'en')).toBe('Denmark (Greenland)');
  });

  it('中国港/澳/台冠「中国」且不套括号', () => {
    expect(countryDisplayName('HK', 'zh')).toBe('中国香港');
    expect(countryDisplayName('MO', 'zh')).toBe('中国澳门');
    expect(countryDisplayName('TW', 'zh')).toBe('中国台湾');
    expect(countryDisplayName('HK', 'en')).toBe('Hong Kong, China');
    expect(countryDisplayName('TW', 'en')).toBe('Taiwan, China');
  });

  it('主权国家原样输出，不被括号污染', () => {
    expect(countryDisplayName('CN', 'zh')).toBe('中国');
    expect(countryDisplayName('DK', 'zh')).toBe('丹麦');
    expect(countryDisplayName('US', 'en')).toBe('United States');
    // 空码（南极站等被排除的条目）不崩，返回空串
    expect(countryDisplayName('', 'zh')).toBe('');
  });

  it('城市表里带属地的城市，国家字段已经是「主权国（地区）」', () => {
    const nuuk = listCities({ locale: 'zh' }).find((c) => c.slug === 'nuuk');
    expect(nuuk?.country).toBe('丹麦（格陵兰）');
    const hk = listCities({ locale: 'zh' }).find((c) => c.slug === 'hong-kong');
    expect(hk?.country).toBe('中国香港');
  });
});

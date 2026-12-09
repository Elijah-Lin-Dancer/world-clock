/**
 * 城市页标题的回归测试。
 *
 * 为什么值得为一个字符串写测试：309 座城市里有 5 组重名（牙买加、圣文森特、
 * 诺福克岛都有「金斯敦」），一旦标题退回成「城市名 + 现在几点」，
 * 立刻出现 3 条一模一样的 `<title>` —— 这是 SEO 里最典型的自伤，
 * 而它**肉眼几乎发现不了**（谁会把 618 个页面的标题挨个比一遍）。
 * 这里把它变成一个会红的用例。
 */
import { describe, expect, it } from 'vitest';
import { listCities } from '@world-clock/tz-core';
import { cityNameCollisions, cityPageHeading, cityPageTitle } from './city-page';

const LANGS = ['zh', 'en'] as const;

describe('城市页标题', () => {
  for (const lang of LANGS) {
    it(`${lang}：309 个页面标题互不相同`, () => {
      const collisions = cityNameCollisions(lang);
      const titles = listCities({ locale: lang }).map((c) =>
        cityPageTitle({ city: c.city, disambiguator: collisions.has(c.city) ? c.country : null }, lang),
      );
      const dupes = titles.filter((t, i) => titles.indexOf(t) !== i);
      expect(dupes).toEqual([]);
      expect(new Set(titles).size).toBe(titles.length);
    });

    it(`${lang}：重名城市带国家，不重名的不带`, () => {
      const collisions = cityNameCollisions(lang);
      // 牙买加的金斯敦：重名，必须带国家
      expect(cityPageHeading({ city: lang === 'zh' ? '金斯敦' : 'Kingston', disambiguator: '牙买加' }, lang)).toContain(
        '牙买加',
      );
      // 东京：不重名，不该冒出国家名
      expect(cityPageHeading({ city: lang === 'zh' ? '东京' : 'Tokyo', disambiguator: null }, lang)).not.toContain(
        '日本',
      );
      // 中文侧 2 组（金斯敦 3 城、乔治敦 2 城），英文侧 4 组（多出 Santa Cruz 与 Santiago）
      expect(collisions.size).toBeGreaterThanOrEqual(2);
    });
  }

  it('中文侧确实存在重名（否则上面的用例是空转）', () => {
    expect([...cityNameCollisions('zh')]).toContain('金斯敦');
    expect([...cityNameCollisions('zh')]).toContain('乔治敦');
  });
});

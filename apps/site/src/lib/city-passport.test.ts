/**
 * 城市页底部护照进度条的回归测试。
 *
 * 两个容易出错的地方：
 * 1. 零印章时必须整条隐藏——第一次来的人不该看到一个 0/8 的空壳；
 * 2. 徽章点亮必须和护照页同一套规则（含「五大洲」），不能城市页少算一枚。
 * 这两条如果只靠肉眼，改一次模板就可能悄悄退化，所以钉成用例。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cityPassportStrip } from './city-passport';

const SITE = process.cwd();
const cityPage = readFileSync(join(SITE, 'src/components/CityPage.astro'), 'utf8');

/** 一条可复现的「城市 → 大洲」表，只服务测试。 */
const CONTINENTS: Record<string, string> = {
  beijing: 'AS',
  tokyo: 'AS',
  london: 'EU',
  paris: 'EU',
  oslo: 'EU',
  madrid: 'EU',
  rome: 'EU',
  berlin: 'EU',
  newyork: 'NA',
  lima: 'SA',
  cairo: 'AF',
  sydney: 'OC',
};
const continentOf = (slug: string): string | undefined => CONTINENTS[slug];

describe('城市页护照进度', () => {
  it('零印章返回 null（整条不显示）', () => {
    expect(cityPassportStrip(921, [], continentOf)).toBeNull();
  });

  it('一枚印章只点亮「第一枚印章」，总数仍是 8 枚', () => {
    const strip = cityPassportStrip(921, ['beijing'], continentOf);
    expect(strip).not.toBeNull();
    expect(strip!.cities).toBe(1);
    expect(strip!.badgeCount).toBe(8);
    expect(strip!.earned).toBe(1);
    expect(strip!.badges.filter((badge) => badge.earned)).toMatchObject([{ kind: 'count', target: 1 }]);
  });

  it('10 座城市点亮两枚城市数徽章，不含五大洲', () => {
    // 四洲、十城：城市数徽章两枚，五大洲还差一洲
    const slugs = ['beijing', 'tokyo', 'london', 'paris', 'oslo', 'madrid', 'rome', 'berlin', 'newyork', 'cairo'];
    const strip = cityPassportStrip(921, slugs, continentOf);
    expect(strip!.cities).toBe(10);
    expect(strip!.earned).toBe(2);
    expect(strip!.badges.filter((badge) => badge.earned).map((badge) => badge.target)).toEqual([1, 10]);
  });

  it('横跨五大洲时点亮「五大洲」，与城市数徽章累计', () => {
    const slugs = ['beijing', 'london', 'newyork', 'lima', 'cairo', 'sydney'];
    const strip = cityPassportStrip(921, slugs, continentOf);
    expect(strip!.earned).toBe(2);
    expect(strip!.badges.filter((badge) => badge.earned).map((badge) => badge.kind)).toEqual([
      'count',
      'continents',
    ]);
  });

  it('全收集点亮全部 8 枚（含「全部城市」）', () => {
    const slugs = Array.from({ length: 921 }, (_, i) => `city-${i}`);
    const codes = ['AS', 'EU', 'NA', 'SA', 'AF'];
    const strip = cityPassportStrip(921, slugs, (slug) => codes[Number(slug.slice(5)) % codes.length]);
    expect(strip!.earned).toBe(8);
    expect(strip!.badgeCount).toBe(8);
  });
});

describe('进度轨组件接线', () => {
  const rail = readFileSync(join(SITE, 'src/components/PassportRail.astro'), 'utf8');
  const cityIndex = readFileSync(join(SITE, 'src/components/CityIndex.astro'), 'utf8');
  const mount = readFileSync(join(SITE, 'src/lib/passport-rail.ts'), 'utf8');

  it('组件自带 8 枚徽章骨架、计数位与护照入口', () => {
    expect(rail).toContain('data-role="passport-rail"');
    expect(rail).toContain('data-role="passport-badges"');
    expect(rail).toContain('data-role="passport-count"');
    expect(rail).toContain('data-role="passport-stamped"');
    expect(rail).toContain('/play/passport/');
  });

  it('默认隐藏：零印章时不占位（display:grid 会盖掉 hidden，必须显式让位）', () => {
    expect(rail).toMatch(/data-role="passport-rail"[^>]*hidden/);
    expect(rail).toMatch(/\.passport-rail\[hidden\]\s*\{[^}]*display:\s*none/);
  });

  it('城市页与索引页都挂同一个组件，不再各写一份', () => {
    expect(cityPage).toContain('<PassportRail');
    expect(cityIndex).toContain('<PassportRail');
    // 旧的内联实现要彻底退场，否则两套样式会打架
    expect(cityPage).not.toContain('city-passport-badge');
    expect(cityPage).not.toContain('data-role="passport-count"');
  });

  it('索引页每颗 chip 带大洲码，进度条因此不必再拉全量城市库', () => {
    expect(cityIndex).toContain('data-continent={c.continent}');
    expect(rail).toContain('[data-slug][data-continent]');
  });

  it('挂载逻辑先查存档再懒加载重依赖', () => {
    // 先读存档、有印章才 import 计算层：零印章的访客不该多下任何 JS
    const storageAt = mount.indexOf("import('./game-storage')");
    const stripAt = mount.indexOf("import('./city-passport')");
    const citiesAt = mount.indexOf("import('@world-clock/tz-core/all-cities')");
    expect(storageAt).toBeGreaterThan(0);
    expect(stripAt).toBeGreaterThan(storageAt);
    expect(citiesAt).toBeGreaterThan(stripAt);
    // 静态 import 全量城市库会让 610 个城市页各背 10 KB
    expect(mount).not.toMatch(/^\s*import\s[^;]*all-cities/m);
  });

  it('有 DOM 大洲表时不加载全量城市库', () => {
    expect(rail).toContain('continentOf: continents.size > 0');
    expect(mount).toContain('if (!continentOf)');
  });
});

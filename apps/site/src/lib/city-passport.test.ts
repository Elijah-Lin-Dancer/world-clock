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
import { composeBadgeDetail } from './passport-rail';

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

  it('「下一枚」是第一枚未点亮的徽章，gap = 目标 − 当前', () => {
    const slugs = ['beijing', 'tokyo', 'london', 'paris', 'oslo', 'madrid', 'rome', 'berlin', 'newyork', 'cairo'];
    const strip = cityPassportStrip(921, slugs, continentOf);
    // 1 城、10 城已点亮，下一枚是 50 城
    expect(strip!.next).toMatchObject({ current: 10, gap: 40 });
    expect(strip!.next!.badge).toMatchObject({ kind: 'count', target: 50 });
  });

  it('城市数都点完、「五大洲」还差时，下一枚指向大洲徽章', () => {
    // 只在一洲（亚洲）盖了 921 座城：城市数全亮，大洲仍是 1/5
    const slugs = Array.from({ length: 921 }, (_, i) => `city-${i}`);
    const strip = cityPassportStrip(921, slugs, () => 'AS');
    expect(strip!.continents).toBe(1);
    expect(strip!.earned).toBe(7);
    expect(strip!.next).toMatchObject({ current: 1, gap: 4 });
    expect(strip!.next!.badge.kind).toBe('continents');
  });

  it('全收集时没有「下一枚」', () => {
    const slugs = Array.from({ length: 921 }, (_, i) => `city-${i}`);
    const codes = ['AS', 'EU', 'NA', 'SA', 'AF'];
    const strip = cityPassportStrip(921, slugs, (slug) => codes[Number(slug.slice(5)) % codes.length]);
    expect(strip!.next).toBeNull();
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
  const passportPage = readFileSync(join(SITE, 'src/components/PassportPage.astro'), 'utf8');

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

  it('卡片变体的徽章可点：按钮 + 一条说明行，页脚变体保持静态', () => {
    // 触屏没有 hover，原生 title 在手机上永远看不到——所以卡片里换成可点的按钮
    expect(rail).toContain('data-role="passport-detail"');
    expect(rail).toContain("variant === 'card' ? (");
    expect(rail).toContain('<button');
    // 页脚那条是回执，不该多出可点元素与说明行
    expect(rail).toMatch(/variant === 'card' && \(\s*<p class="passport-rail-detail"/);
  });

  it('护照页的徽章用同一个 badgeProgress：显示「还差多少」并画细进度条', () => {
    expect(passportPage).toContain("from '../lib/achievement-progress'");
    expect(passportPage).toContain('badgeProgress(badge, progress)');
    expect(passportPage).toContain('data-role="achievement-meter"');
    expect(passportPage).toContain('data-badge-gap={t(lang, \'passport.badgeGap\')}');
    // 数字与「还差」分两段，窄屏只在段间断行
    expect(passportPage).toContain('data-role="achievement-count"');
    expect(passportPage).toContain('data-role="achievement-note"');
  });

  it('护照页顶部有「下一枚」小结，和收集卡共用同一模板', () => {
    expect(passportPage).toContain('data-role="passport-next"');
    expect(passportPage).toContain("data-next={t(lang, 'passport.railNext')}");
    expect(passportPage).toContain("data-next-done={t(lang, 'passport.railDone')}");
    expect(passportPage).toContain("badges.find((entry) => !entry.earned)");
  });

  it('说明行不重复名称：描述已包含名称时省掉描述', () => {
    expect(composeBadgeDetail('Five continents', 'Across five continents.', '5 / 5')).toBe(
      'Five continents · 5 / 5',
    );
    expect(composeBadgeDetail('五大洲', '横跨五大洲。', '5 / 5')).toBe('五大洲 · 5 / 5');
    // 描述有新信息就保留
    expect(composeBadgeDetail('50 cities', 'Half a hundred.', '12 / 50')).toBe(
      '50 cities · Half a hundred. · 12 / 50',
    );
  });

  it('说明行三种操作都接：hover、focus、点按，并可 Esc / 点空白收起', () => {
    expect(mount).toContain("addEventListener('pointerenter'");
    expect(mount).toContain("addEventListener('focus'");
    expect(mount).toContain("addEventListener('click'");
    expect(mount).toContain("event.key === 'Escape'");
    // 徽章名与描述沿用护照页那套键，避免两处叫法漂移
    expect(mount).toContain("`${labelKey(badge, total)}Desc`");
    expect(mount).toContain('achievementLabelKey');
  });

  it('有 DOM 大洲表时不加载全量城市库', () => {
    expect(rail).toContain('continentOf: continents.size > 0');
    expect(mount).toContain('if (!continentOf)');
  });
});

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

describe('城市页模板接线', () => {
  it('底部有进度条骨架、8 枚徽章与护照入口', () => {
    expect(cityPage).toContain('data-role="city-passport"');
    expect(cityPage).toContain('data-role="passport-badges"');
    expect(cityPage).toContain('data-role="passport-count"');
    expect(cityPage).toContain('/play/passport/');
    // 默认隐藏：没有印章（或没跑 JS）时不能露出空进度
    expect(cityPage).toMatch(/data-role="city-passport"[^>]*hidden/);
  });

  it('总数从进度条自身的 data 读取（不是页面根节点）', () => {
    const clientScript = cityPage.slice(cityPage.lastIndexOf('<script>'));
    expect(clientScript).toContain('passportPanel?.dataset.passportTotal');
  });

  it('客户端脚本懒加载全量城市库，不把它拖进首屏', () => {
    const clientScript = cityPage.slice(cityPage.lastIndexOf('<script>'));
    expect(clientScript).toContain("import('../lib/city-passport')");
    expect(clientScript).toMatch(/import\('@world-clock\/tz-core\/all-cities'\)/);
    // 静态 import 全量库会让 610 个城市页各背 15 KB
    expect(clientScript).not.toMatch(/^\s*import\s[^;]*all-cities/m);
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listCountries } from '@world-clock/tz-core';
import MAPS from './country-maps.json';

const SITE = process.cwd();
const pub = (p: string): string => join(SITE, 'public', p);

/**
 * 国家页的国旗与本国地图（用户第 3、6 条反馈）。
 *
 * 这些断言不测「好不好看」，只钉住三类会静默坏掉的事：
 * 文件没生成（页面变破图）、地图里混进了不该有的边界（政治事故）、
 * 资源清单与页面清单漂移（新增国家时忘了跑脚本）。
 */
describe('国家页：国旗与地图', () => {
  const slugs = listCountries().map((c) => c.slug);

  it('17 个国家每张地图都生成了，清单与页面清单一致', () => {
    const missing = slugs.filter((slug) => !existsSync(pub(`country-maps/${slug}.svg`)));
    expect(missing, `这些国家没有地图：${missing.join(', ')}`).toEqual([]);
    const extra = Object.keys(MAPS).filter((slug) => !slugs.includes(slug));
    expect(extra, `清单里有页面不存在的国家：${extra.join(', ')}`).toEqual([]);
  });

  it('SVG 的 viewBox 与清单里的宽高一致（否则页面预留的高度是错的）', () => {
    for (const slug of slugs) {
      const svg = readFileSync(pub(`country-maps/${slug}.svg`), 'utf8');
      const m = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
      expect(m, `${slug}.svg 没有 viewBox`).not.toBeNull();
      const meta = (MAPS as Record<string, { width: number; height: number }>)[slug];
      expect(Number(m![1]), `${slug} 宽度`).toBe(meta.width);
      expect(Number(m![2]), `${slug} 高度`).toBe(meta.height);
    }
  });

  it('地图上确实画了城市点，且数量与清单一致', () => {
    for (const slug of slugs) {
      const svg = readFileSync(pub(`country-maps/${slug}.svg`), 'utf8');
      const meta = (MAPS as Record<string, { cities: number; borderless: boolean }>)[slug];
      const dots = (svg.match(/<circle /g) ?? []).length;
      // borderless 版每个城市两圈（光晕 + 实点）
      const expected = meta.borderless ? meta.cities * 2 : meta.cities;
      expect(dots, `${slug} 的城市点数`).toBeGreaterThanOrEqual(expected);
    }
  });

  /*
   * 政治红线（第 1 条反馈的直接延伸）：中国页的地图**不许出现任何边界线**。
   *
   * 原因是《地图管理条例》要求公开地图经审核，而 Natural Earth 的国界是 de facto
   * 口径（藏南等段与我国主张不一致）。所以中国页只画「城市点 + 整点经线 + UTC 刻度」，
   * 一条国界/省界都没有。这条测试就是防止有人「顺手把边界加回去」。
   */
  it('中国地图不含国界/省界，只标城市与时区刻度', () => {
    const svg = readFileSync(pub('country-maps/china.svg'), 'utf8');
    expect(svg, '中国地图出现了行政区界线').not.toContain('stroke-opacity="0.22"');
    expect(svg, '中国地图出现了国界').not.toContain('stroke-opacity="0.6"');
    expect(svg, '中国地图必须有 UTC 时区刻度').toContain('UTC+8');
    // 不能有填充的国土多边形（填充 = 画了轮廓）
    expect(svg, '中国地图出现了国土填充').not.toContain('fill-opacity="0.07"');
  });

  it('其余国家必须有国界（否则地图就是一张散点图）', () => {
    for (const slug of ['russia', 'united-states', 'brazil', 'canada']) {
      const svg = readFileSync(pub(`country-maps/${slug}.svg`), 'utf8');
      expect(svg, `${slug} 缺国界`).toContain('stroke-opacity="0.6"');
      expect(svg, `${slug} 缺行政区界线`).toContain('stroke-opacity="0.22"');
    }
  });

  it('英文版地图单独出一张（城市名不能中英混排）', () => {
    for (const slug of slugs) {
      const en = pub(`country-maps/${slug}.en.svg`);
      expect(existsSync(en), `${slug} 缺英文版地图`).toBe(true);
      const svg = readFileSync(en, 'utf8');
      // 英文版的标签里不该出现汉字
      const names = [...svg.matchAll(/>([^<]+)<\/text>/g)].map((m) => m[1]);
      const cjk = names.filter((n) => /[\u4e00-\u9fff]/.test(n));
      expect(cjk, `${slug} 英文版仍有中文城市名：${cjk.slice(0, 3).join(',')}`).toEqual([]);
    }
  });

  it('17 面国旗都在，且是真的 SVG', () => {
    for (const country of listCountries()) {
      const file = pub(`flags/${country.countryCode.toLowerCase()}.svg`);
      expect(existsSync(file), `${country.countryCode} 没有国旗`).toBe(true);
      const head = readFileSync(file, 'utf8').slice(0, 200);
      expect(head, `${country.countryCode}.svg 不是 SVG`).toContain('<svg');
    }
    // 五星红旗的红色必须是标准色（#ee1c25 或 #de2910 系列），防止误换成别的图
    const cn = readFileSync(pub('flags/cn.svg'), 'utf8').toLowerCase();
    expect(/ee1c25|de2910|ff0000|e70012/.test(cn), '中国国旗底色不对').toBe(true);
  });

  it('国家页组件按 slug 查清单，缺图时不渲染 <img>', () => {
    const src = readFileSync(join(SITE, 'src/components/CountryPage.astro'), 'utf8');
    expect(src).toContain('COUNTRY_MAPS');
    expect(src).toMatch(/mapUrl\s*&&\s*map\s*&&/);
    expect(src).toContain('countrypage.flagAlt');
  });
});

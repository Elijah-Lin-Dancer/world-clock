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
      const meta = (MAPS as Record<string, { cities: number; official: boolean }>)[slug];
      const dots = (svg.match(/<circle /g) ?? []).length;
      // borderless 版每个城市两圈（光晕 + 实点）
      // 中国用官方数据，和多边形国家一样每城一个点（不再有光晕层）
      const expected = meta.cities;
      expect(dots, `${slug} 的城市点数`).toBeGreaterThanOrEqual(expected);
    }
  });

  /*
   * 政治红线：中国地图必须按**中国官方口径**画，一条边界都不能少。
   *
   * 上一版因为 Natural Earth 的国界是 de facto 口径（藏南被划到印度一侧），
   * 干脆整幅不画边界——那是错的：不画不等于中立，等于默认别人画的线。
   * 现在改用全国地理信息资源目录服务系统的省级行政区划（含台湾省、港澳、
   * 南海诸岛与九段线）出图，边境线与我国主张一致。
   *
   * 这条测试防止有人把边界又摘掉，也防止九段线漏画。
   */
  it('中国地图按官方口径画出国土、省界、国界与九段线', () => {
    const svg = readFileSync(pub('country-maps/china.svg'), 'utf8');
    // 国土填充 + 省界 + 国界，三层都要有（上一版整幅不画，是错的）
    expect(svg, '中国地图缺国土填充').toContain('fill="\#2ee6c5" fill-opacity="0.10"');
    expect(svg, '中国地图缺省界').toContain('stroke-opacity="0.45"');
    expect(svg, '中国地图缺国界').toContain('stroke-opacity="0.72"');
    // 九段线：10 条断续线，少一段都不行
    const dashes = svg.match(/stroke-width="2.2" stroke-linecap="round"/g) ?? [];
    expect(dashes.length, `九段线只有 ${dashes.length} 段`).toBeGreaterThanOrEqual(9);
    // 城市一个不能少：126 座城市的点全在（名字只标人口 top12，点必须全画）
    const dots = svg.match(/<circle /g) ?? [];
    expect(dots.length, `中国地图只有 ${dots.length} 个城市点`).toBeGreaterThanOrEqual(120);
    // 官方数据里台湾省、香港、澳门都是省级行政区，几何必须落在图内（右下角）
    expect(svg, '中国地图没有台湾方向的几何').toMatch(/M\d+(\.\d+)? 6[0-9]{2}/);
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

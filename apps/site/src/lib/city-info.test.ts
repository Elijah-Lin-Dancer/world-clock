/**
 * 主页球体「城市信息卡」的源码契约。
 *
 * 信息卡是新增能力，最容易出的回归是：入口按钮被改没、Esc 关闭被删、
 * 字典只加了一语（英文页缺键）、或改动泄漏到二级页。这些都是文件层约束，
 * 构建脚本与浏览器交互都不一定能立刻抓住——钉在这里。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zh from '../i18n/zh.json';
import en from '../i18n/en.json';

const home = readFileSync(join(process.cwd(), 'src/components/GlobeHome.astro'), 'utf8');

const INFO_KEYS = [
  'info.open', 'info.close', 'info.timezone', 'info.offset',
  'info.dstOn', 'info.dstOff', 'info.sun', 'info.sunLine', 'info.vs', 'info.vsTitle',
  'info.sameTime', 'info.viewCity', 'info.vsNone', 'info.popLabel', 'info.credit',
];

describe('主页城市信息卡契约', () => {
  it('中英字典的 info.* 键完全齐平', () => {
    for (const key of INFO_KEYS) {
      expect(zh, `zh 缺 ${key}`).toHaveProperty(key);
      expect(en, `en 缺 ${key}`).toHaveProperty(key);
      expect((zh as Record<string, string>)[key]).not.toBe('');
      expect((en as Record<string, string>)[key]).not.toBe('');
    }
  });

  it('SSR 有信息卡容器（role=dialog）与 ⓘ 双入口', () => {
    expect(home).toContain('data-role="city-info"');
    expect(home).toContain('role="dialog"');
    expect(home).toContain('class="box-info"');   // 球上时间卡里的鼠标入口
    expect(home).toContain('class="dock-info"');  // dock 卡里的键盘入口
  });

  it('ⓘ 点击被拦在加槽逻辑之前（同一个 click handler 内 info 分支先于 globeCity）', () => {
    // 从 info-slug 拦截处向后截取 click handler 尾部，globeCity 加槽分支必须在它之后
    const infoAt = home.indexOf("closest<HTMLElement>('[data-info-slug]')");
    expect(infoAt).toBeGreaterThan(-1);
    const tail = home.slice(infoAt);
    const globeAt = tail.indexOf("closest<HTMLElement>('[data-globe-city]')");
    expect(globeAt, '加槽分支应出现在 ⓘ 拦截之后').toBeGreaterThan(0);
    expect(tail.slice(0, globeAt)).toContain('openInfo(slug)');
    expect(tail.slice(0, globeAt)).toContain('return;');
  });

  it('Esc 关闭 + 每秒刷新时钟均已接线', () => {
    expect(home).toMatch(/event\.key === 'Escape'\s*&&\s*infoSlug/);
    expect(home).toContain('refreshInfoClock(now)');
  });

  it('时差复用 tz-core 偏移事实，不在页面重算时区', () => {
    expect(home).toContain('deltaLabel(diff)');
    expect(home).toContain('zonedAt(m.zone, now).utcOffsetMinutes');
    expect(home).toContain('zonedAt(meta.zone, now).utcOffsetMinutes');
  });

  it('挑战模式禁止弹卡（防泄题）', () => {
    expect(home).toContain('if (huntMode && !huntOver) return; // 挑战模式不开卡');
  });
});

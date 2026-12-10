import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../', import.meta.url).pathname;

describe('首页日出日落行（S 扩展）', () => {
  it('ClockApp 卡片含 sun 行并调用 sunTimes', () => {
    const src = readFileSync(`${root}src/components/ClockApp.astro`, 'utf8');
    expect(src).toContain('data-role="sun"');
    expect(src).toContain('sunTimes(');
    expect(src).toContain('clock.sunLine');
    // 极昼极夜显式标注，不许空行
    expect(src).toContain('clock.polarDay');
    expect(src).toContain('clock.polarNight');
  });

  it('i18n 键两语齐平且非空', async () => {
    const { default: zh } = await import('../i18n/zh.json');
    const { default: en } = await import('../i18n/en.json');
    for (const key of ['clock.sunLine', 'clock.polarDay', 'clock.polarNight', 'play.difficulty']) {
      expect(zh[key as keyof typeof zh], `zh 缺 ${key}`).toBeTruthy();
      expect(en[key as keyof typeof en], `en 缺 ${key}`).toBeTruthy();
    }
  });
});

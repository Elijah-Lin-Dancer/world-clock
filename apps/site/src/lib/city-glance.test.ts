import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nextSunEvent } from './city-glance';

const H = 3_600_000;
const base = Date.UTC(2026, 11, 14, 0, 0, 0);

const today = {
  kind: 'normal' as const,
  sunrise: base + 7 * H,
  sunset: base + 17 * H,
};
const tomorrow = { sunrise: base + 24 * H + 7 * H };

describe('城市页「下一个太阳事件」', () => {
  it('日出前，下一个是日出', () => {
    expect(nextSunEvent(today, tomorrow, base + 5 * H)).toEqual({ kind: 'sunrise', at: base + 7 * H });
  });

  it('白天，下一个是日落', () => {
    expect(nextSunEvent(today, tomorrow, base + 12 * H)).toEqual({ kind: 'sunset', at: base + 17 * H });
  });

  it('日落后，用明天的日出，而不是已经过去的今天的日出', () => {
    expect(nextSunEvent(today, tomorrow, base + 20 * H)).toEqual({
      kind: 'sunrise',
      at: base + 24 * H + 7 * H,
    });
  });

  it('恰好卡在日出那一刻算日出已过', () => {
    expect(nextSunEvent(today, tomorrow, base + 7 * H)).toEqual({ kind: 'sunset', at: base + 17 * H });
  });

  it('极昼极夜没有可倒计时的事件', () => {
    expect(nextSunEvent({ kind: 'polar-day', sunrise: null, sunset: null }, tomorrow, base)).toBeNull();
    expect(nextSunEvent({ kind: 'polar-night', sunrise: null, sunset: null }, tomorrow, base)).toBeNull();
  });

  it('明天那份解缺失时返回 null，不硬编一个假时刻', () => {
    expect(nextSunEvent(today, null, base + 20 * H)).toBeNull();
  });
});

describe('城市页「一眼」接线', () => {
  const page = readFileSync(join(process.cwd(), 'src/components/CityPage.astro'), 'utf8');

  it('英雄卡底部有一行小结，且用的文案键都进了客户端字典', () => {
    expect(page).toContain('data-live="glance"');
    for (const key of ['citypage.glanceDaylight', 'citypage.glanceSunset', 'citypage.glanceSunrise']) {
      expect(page).toContain(`'${key}'`);
    }
  });

  it('下一事件走 nextSunEvent，不自己再判一遍日出日落', () => {
    expect(page).toContain('nextSunEvent(sun, nextDaySun, now)');
    // 日落后要用「明天」的日出，日切换时顺手把明天那份也算出来
    expect(page).toContain('sunTimes(lat, lng, now + 86_400_000)');
  });

  it('运行时创建的强调段必须 :global，否则 Astro 的 scope 会把它漏掉', () => {
    expect(page).toContain(':global(.city-glance-live)');
  });
});
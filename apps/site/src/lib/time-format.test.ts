/**
 * 时间文案格式的测试。
 *
 * 为什么单独测这个文件：它同时被**城市页**与**时区页**消费
 * （两页都有「与邻近城市/主要城市的时差」这一项），
 * 格式一旦改，两页同时变——而用户看到的是「两个页面的时差写法不一样」，
 * 那种不一致比单个数字错更难解释。
 */
import { describe, expect, it } from 'vitest';
import { deltaLabel, splitHours } from './time-format';

describe('时差标签', () => {
  it('整小时不带分钟（不要「7 小时 0 分」）', () => {
    expect(deltaLabel(60)).toBe('+1h');
    expect(deltaLabel(-60)).toBe('−1h');
    expect(deltaLabel(7 * 60)).toBe('+7h');
  });

  it('半小时写成「3h30m」而不是「3.30」（后者会被读成 3.3 小时）', () => {
    // 印度 +5:30 与日本 +9:00 的差就是 −3h30m——
    // 这个歧义在真实数据里会出现，不是假想。
    expect(deltaLabel(-210)).toBe('−3h30m');
    expect(deltaLabel(210)).toBe('+3h30m');
  });

  it('零差写成 ±0（不是 +0h）', () => {
    expect(deltaLabel(0)).toBe('±0');
  });

  it('负号用 U+2212 而不是 ASCII 连字符（与排版里的减号一致）', () => {
    expect(deltaLabel(-60)).toContain('−');
    expect(deltaLabel(-60)).not.toContain('-');
  });

  it('分钟一律补两位（-1h05m 而不是 -1h5m）', () => {
    expect(deltaLabel(-65)).toBe('−1h05m');
  });
});

describe('时差拆解', () => {
  it('整数小时不带余数', () => {
    expect(splitHours(120)).toEqual({ h: 2, m: 0 });
  });

  it('负数取绝对值后拆解（符号由调用方处理）', () => {
    expect(splitHours(-210)).toEqual({ h: 3, m: 30 });
  });
});

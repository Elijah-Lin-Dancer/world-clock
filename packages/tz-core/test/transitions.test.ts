import { describe, expect, it } from 'vitest';
import { asInstant, nextTransition, zonedAt } from '../src/index';

const at = (iso: string) => asInstant(Date.parse(iso));

/**
 * 已知的 2026 年切换（美国：3 月第二个周日 / 11 月第一个周日；
 * 欧盟：3 月与 10 月最后一个周日 01:00 UTC）。
 * 这些日期是可查证的事实，不是从实现里抄的——用例若通过，说明扫描与二分是对的。
 */
describe('下一次时区切换', () => {
  it('纽约：2026-03-08 07:00Z 从 -05:00 跳到 -04:00', () => {
    const t = nextTransition('America/New_York', at('2026-01-15T00:00:00Z'))!;
    expect(new Date(t.at).toISOString()).toBe('2026-03-08T07:00:00.000Z');
    expect(t.offsetBefore).toBe(-300);
    expect(t.offsetAfter).toBe(-240);
  });

  it('纽约：秋季回拨 2026-11-01 06:00Z 从 -04:00 回到 -05:00', () => {
    const t = nextTransition('America/New_York', at('2026-09-01T00:00:00Z'))!;
    expect(new Date(t.at).toISOString()).toBe('2026-11-01T06:00:00.000Z');
    expect(t.offsetBefore).toBe(-240);
    expect(t.offsetAfter).toBe(-300);
  });

  it('伦敦：2026-03-29 01:00Z 进入夏令时', () => {
    const t = nextTransition('Europe/London', at('2026-01-15T00:00:00Z'))!;
    expect(new Date(t.at).toISOString()).toBe('2026-03-29T01:00:00.000Z');
    expect(t.offsetBefore).toBe(0);
    expect(t.offsetAfter).toBe(60);
  });

  it('东京：没有夏令时，返回 null', () => {
    expect(nextTransition('Asia/Tokyo', at('2026-01-15T00:00:00Z'))).toBeNull();
  });

  it('返回时刻正好是分界线：前一分钟还是旧偏移，这一分钟已是新偏移', () => {
    for (const [zone, from] of [
      ['America/New_York', '2026-01-15T00:00:00Z'],
      ['Europe/London', '2026-01-15T00:00:00Z'],
      ['Australia/Sydney', '2026-06-01T00:00:00Z'],
      ['America/Santiago', '2026-06-01T00:00:00Z'],
    ] as const) {
      const t = nextTransition(zone, at(from))!;
      expect(zonedAt(zone, asInstant(t.at - 60_000)).utcOffsetMinutes).toBe(t.offsetBefore);
      expect(zonedAt(zone, t.at).utcOffsetMinutes).toBe(t.offsetAfter);
    }
  });
});

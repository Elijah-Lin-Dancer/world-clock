import { describe, expect, it } from 'vitest';
import { asInstant, resolveLocal, zonedAt } from '../src/index';
import type { LocalDateTime } from '../src/index';

const local = (year: number, month: number, day: number, hour: number, minute = 0): LocalDateTime => ({
  year,
  month,
  day,
  hour,
  minute,
});

const utc = (y: number, m: number, d: number, h: number, min = 0) => Date.UTC(y, m - 1, d, h, min);

describe('resolveLocal · exact', () => {
  it('东京 2026-12-09 11:00 唯一对应 02:00Z', () => {
    const r = resolveLocal('Asia/Tokyo', local(2026, 12, 9, 11, 0));
    expect(r.kind).toBe('exact');
    if (r.kind !== 'exact') throw new Error('unreachable');
    expect(r.instant).toBe(utc(2026, 12, 9, 2, 0));
  });

  it('纽约秋季回拨后的 02:00 只有一个解（EST）', () => {
    const r = resolveLocal('America/New_York', local(2026, 11, 1, 2, 0));
    expect(r.kind).toBe('exact');
    if (r.kind !== 'exact') throw new Error('unreachable');
    expect(r.instant).toBe(utc(2026, 11, 1, 7, 0));
  });
});

describe('resolveLocal · gap（春季前跳）', () => {
  it('纽约 2026-03-08 02:30 不存在，前移到 03:30 且报缺口 60 分钟', () => {
    const r = resolveLocal('America/New_York', local(2026, 3, 8, 2, 30));
    expect(r.kind).toBe('gap');
    if (r.kind !== 'gap') throw new Error('unreachable');

    expect(r.skippedMinutes).toBe(60);
    expect(r.instant).toBe(utc(2026, 3, 8, 7, 30));

    // 回读校验：这个 instant 在该时区确实是 03:30，而不是 02:30
    const back = zonedAt('America/New_York', asInstant(r.instant));
    expect(back.local.hour).toBe(3);
    expect(back.local.minute).toBe(30);
    expect(back.utcOffsetMinutes).toBe(-240);
  });

  it('缺口起点 02:00 也被判定为 gap，前移到 03:00', () => {
    const r = resolveLocal('America/New_York', local(2026, 3, 8, 2, 0));
    expect(r.kind).toBe('gap');
    if (r.kind !== 'gap') throw new Error('unreachable');
    expect(r.instant).toBe(utc(2026, 3, 8, 7, 0));
    expect(r.skippedMinutes).toBe(60);
  });

  it('缺口结束后的 03:00 是 exact，不是 gap', () => {
    const r = resolveLocal('America/New_York', local(2026, 3, 8, 3, 0));
    expect(r.kind).toBe('exact');
  });
});

describe('resolveLocal · ambiguous（秋季回拨）', () => {
  it('纽约 2026-11-01 01:30 有两个解，早晚各一，不替调用方选', () => {
    const r = resolveLocal('America/New_York', local(2026, 11, 1, 1, 30));
    expect(r.kind).toBe('ambiguous');
    if (r.kind !== 'ambiguous') throw new Error('unreachable');

    const [early, late] = r.instants;
    expect(early).toBe(utc(2026, 11, 1, 5, 30)); // EDT，UTC-4
    expect(late).toBe(utc(2026, 11, 1, 6, 30)); // EST，UTC-5
    expect(late - early).toBe(60 * 60 * 1000);

    // 两个解回读出来都是同一个墙上时间，只是偏移不同
    expect(zonedAt('America/New_York', asInstant(early)).utcOffsetMinutes).toBe(-240);
    expect(zonedAt('America/New_York', asInstant(late)).utcOffsetMinutes).toBe(-300);
  });

  it('回拨当日的 01:00 同样是二义的', () => {
    const r = resolveLocal('America/New_York', local(2026, 11, 1, 1, 0));
    expect(r.kind).toBe('ambiguous');
  });

  it('无夏令时的时区永远不返回 ambiguous', () => {
    const r = resolveLocal('Asia/Shanghai', local(2026, 11, 1, 1, 30));
    expect(r.kind).toBe('exact');
  });
});

describe('resolveLocal · 输入校验', () => {
  it('2 月 30 日直接抛 RangeError，不允许静默滚到 3 月', () => {
    expect(() => resolveLocal('Asia/Tokyo', local(2026, 2, 30, 10))).toThrow(RangeError);
  });

  it('小时越界抛 RangeError', () => {
    expect(() => resolveLocal('Asia/Tokyo', local(2026, 12, 9, 25))).toThrow(RangeError);
  });

  it('非法时区名抛 RangeError 而不是 NaN', () => {
    expect(() => resolveLocal('Asia/Not_A_City', local(2026, 12, 9, 10))).toThrow(RangeError);
  });
});

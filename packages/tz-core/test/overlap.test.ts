import { describe, expect, it } from 'vitest';
import { findOverlap } from '../src/index';

const WORK = { startMinute: 9 * 60, endMinute: 18 * 60 }; // 09:00–18:00

const utc = (y: number, m: number, d: number, h: number, min = 0) => Date.UTC(y, m - 1, d, h, min);

describe('findOverlap · 基本求交', () => {
  it('北京与东京：完全重叠 8 小时', () => {
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'Asia/Tokyo'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: WORK,
    });

    expect(slots).toHaveLength(1);
    const slot = slots[0];

    // 北京 09:00 = 01:00Z；东京 18:00 = 09:00Z
    expect(slot.start).toBe(utc(2026, 12, 9, 1));
    expect(slot.end).toBe(utc(2026, 12, 9, 9));
    expect(slot.minutes).toBe(480);

    expect(slot.locals).toHaveLength(2);
    expect(slot.locals[0].local.hour).toBe(9);
    expect(slot.locals[1].local.hour).toBe(10);
    expect(slot.locals.every((l) => l.inWorkHours)).toBe(true);
  });

  it('北京与伦敦：只重叠 1 小时', () => {
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'Europe/London'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: WORK,
    });

    expect(slots).toHaveLength(1);
    expect(slots[0].start).toBe(utc(2026, 12, 9, 9));
    expect(slots[0].end).toBe(utc(2026, 12, 9, 10));
    expect(slots[0].minutes).toBe(60);
  });

  it('北京与纽约：白天完全不重叠，返回空数组', () => {
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'America/New_York'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: WORK,
    });

    // 北京 09–18 = 01:00Z–10:00Z；纽约 09–18 = 14:00Z–23:00Z
    expect(slots).toEqual([]);
  });
});

describe('findOverlap · 对齐', () => {
  it('加德满都 +5:45 让起点落在 03:15Z，按 60 分钟对齐到 04:00Z', () => {
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'Asia/Kathmandu'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: WORK,
      granularityMinutes: 60,
    });

    expect(slots).toHaveLength(1);
    expect(slots[0].start).toBe(utc(2026, 12, 9, 4));
    expect(slots[0].end).toBe(utc(2026, 12, 9, 10));
    expect(slots[0].minutes).toBe(360);
  });

  it('对齐后不足一刻时保留原始区间，不返回空', () => {
    // 北京与伦敦重叠 1 小时，用 90 分钟粒度会把区间对齐成空
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'Europe/London'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: WORK,
      granularityMinutes: 60,
    });

    expect(slots).toHaveLength(1);
    expect(slots[0].minutes).toBe(60);
  });
});

describe('findOverlap · 夏令时影响', () => {
  it('回拨日的重叠区间被标记 dstAmbiguous', () => {
    // 2026-11-01 美国回拨，纽约与芝加哥的 01:00 都出现两次
    const slots = findOverlap({
      zones: ['America/New_York', 'America/Chicago'],
      date: '2026-11-01',
      anchorZone: 'America/New_York',
      work: { startMinute: 60, endMinute: 240 }, // 01:00–04:00
    });

    expect(slots).toHaveLength(1);
    expect(slots[0].locals.some((l) => l.dstAmbiguous)).toBe(true);
  });
});

describe('findOverlap · 午休', () => {
  it('午休把重叠窗口切成两段，而不是整段消失', () => {
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'Asia/Tokyo'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: {
        startMinute: 9 * 60,
        endMinute: 18 * 60,
        lunchStartMinute: 12 * 60,
        lunchEndMinute: 13 * 60,
      },
    });

    expect(slots).toHaveLength(2);
    expect(slots.map((s) => s.minutes)).toEqual([120, 240]);
  });

  it('午休必须成对出现，且落在工作段内', () => {
    expect(() =>
      findOverlap({
        zones: ['Asia/Shanghai', 'Asia/Tokyo'],
        date: '2026-12-09',
        anchorZone: 'Asia/Shanghai',
        work: { startMinute: 9 * 60, endMinute: 18 * 60, lunchStartMinute: 12 * 60 },
      }),
    ).toThrow(RangeError);

    expect(() =>
      findOverlap({
        zones: ['Asia/Shanghai', 'Asia/Tokyo'],
        date: '2026-12-09',
        anchorZone: 'Asia/Shanghai',
        work: {
          startMinute: 9 * 60,
          endMinute: 18 * 60,
          lunchStartMinute: 8 * 60,
          lunchEndMinute: 13 * 60,
        },
      }),
    ).toThrow(RangeError);
  });
});

describe('findOverlap · 参数校验', () => {
  it('少于两个时区抛 RangeError', () => {
    expect(() =>
      findOverlap({
        zones: ['Asia/Shanghai'],
        date: '2026-12-09',
        anchorZone: 'Asia/Shanghai',
        work: WORK,
      }),
    ).toThrow(RangeError);
  });

  it('日期格式错误抛 RangeError', () => {
    expect(() =>
      findOverlap({
        zones: ['Asia/Shanghai', 'Asia/Tokyo'],
        date: '2026/12/09',
        anchorZone: 'Asia/Shanghai',
        work: WORK,
      }),
    ).toThrow(RangeError);
  });

  it('工作时段结束早于开始抛 RangeError（跨午夜不在 v1 范围）', () => {
    expect(() =>
      findOverlap({
        zones: ['Asia/Shanghai', 'Asia/Tokyo'],
        date: '2026-12-09',
        anchorZone: 'Asia/Shanghai',
        work: { startMinute: 1080, endMinute: 120 },
      }),
    ).toThrow(RangeError);
  });
});

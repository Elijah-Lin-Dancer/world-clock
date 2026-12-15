/**
 * DST 测试矩阵（Phase 3 E）。
 *
 * 这里刻意不只测「纽约一年两次」：真实世界的坑包括整日消失、半小时偏移、
 * 历史规则变更与未来规则。每条都回读墙上时间，避免只对某个内部字段自证。
 */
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

const offsetAt = (zone: string, resolution: ReturnType<typeof resolveLocal>): number => {
  if (resolution.kind === 'ambiguous') throw new Error('expected single instant');
  return zonedAt(zone, asInstant(resolution.instant)).utcOffsetMinutes;
};

describe('DST 矩阵 · 2027 未来规则', () => {
  it('纽约 2027-03-14 02:30 落在春季缺口，前移 60 分钟到 03:30', () => {
    const r = resolveLocal('America/New_York', local(2027, 3, 14, 2, 30));
    expect(r.kind).toBe('gap');
    if (r.kind !== 'gap') throw new Error('unreachable');
    expect(r.skippedMinutes).toBe(60);
    const back = zonedAt('America/New_York', asInstant(r.instant));
    expect([back.local.hour, back.local.minute]).toEqual([3, 30]);
    expect(back.utcOffsetMinutes).toBe(-240);
  });

  it('纽约 2027-11-07 01:30 出现两次，早晚相差 60 分钟', () => {
    const r = resolveLocal('America/New_York', local(2027, 11, 7, 1, 30));
    expect(r.kind).toBe('ambiguous');
    if (r.kind !== 'ambiguous') throw new Error('unreachable');
    expect(r.instants[1] - r.instants[0]).toBe(60 * 60 * 1000);
  });
});

describe('DST 矩阵 · 非整点偏移', () => {
  it('加德满都 UTC+5:45', () => {
    const r = resolveLocal('Asia/Kathmandu', local(2026, 12, 15, 12));
    expect(r.kind).toBe('exact');
    expect(offsetAt('Asia/Kathmandu', r)).toBe(345);
  });

  it('尤克拉 UTC+8:45', () => {
    const r = resolveLocal('Australia/Eucla', local(2026, 12, 15, 12));
    expect(r.kind).toBe('exact');
    expect(offsetAt('Australia/Eucla', r)).toBe(525);
  });

  it('查塔姆群岛 UTC+13:45（南半球夏令时）', () => {
    const r = resolveLocal('Pacific/Chatham', local(2026, 12, 15, 12));
    expect(r.kind).toBe('exact');
    expect(offsetAt('Pacific/Chatham', r)).toBe(825);
  });

  it('豪勋爵岛回拨只有 30 分钟，01:45 出现两次', () => {
    const r = resolveLocal('Australia/Lord_Howe', local(2027, 4, 4, 1, 45));
    expect(r.kind).toBe('ambiguous');
    if (r.kind !== 'ambiguous') throw new Error('unreachable');
    expect(r.instants[1] - r.instants[0]).toBe(30 * 60 * 1000);
  });
});

describe('DST 矩阵 · 历史规则', () => {
  it('上海 1988-07-01 处于历史夏令时 UTC+9', () => {
    const r = resolveLocal('Asia/Shanghai', local(1988, 7, 1, 12));
    expect(r.kind).toBe('exact');
    expect(offsetAt('Asia/Shanghai', r)).toBe(540);
  });

  it('莫斯科 2014-07-01 为 UTC+4', () => {
    const r = resolveLocal('Europe/Moscow', local(2014, 7, 1, 12));
    expect(r.kind).toBe('exact');
    expect(offsetAt('Europe/Moscow', r)).toBe(240);
  });

  it('萨摩亚 2011-12-30 整日不存在，缺口 1440 分钟，回读为 12-31 12:00', () => {
    const r = resolveLocal('Pacific/Apia', local(2011, 12, 30, 12));
    expect(r.kind).toBe('gap');
    if (r.kind !== 'gap') throw new Error('unreachable');
    expect(r.skippedMinutes).toBe(1440);
    const back = zonedAt('Pacific/Apia', asInstant(r.instant));
    expect([back.local.month, back.local.day, back.local.hour]).toEqual([12, 31, 12]);
    expect(back.utcOffsetMinutes).toBe(840);
  });
});

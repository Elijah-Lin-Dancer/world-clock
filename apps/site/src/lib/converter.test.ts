/**
 * 换算器数据层测试。
 *
 * 期望值全部用**独立路径**算：墙上时间用 Intl 直接 fmt，而不是拿 convertAt 的输出当期望。
 * 这样测的是「换算器算得对不对」，不是「函数等于自己」。
 */
import { describe, expect, it } from 'vitest';
import { convertAt, dayLabel, parseLocalInput, instantToInputValue, currentHourInputValue } from './converter';

type Lang = 'zh' | 'en';

/** 独立算：某绝对时刻在 zone 的 HH:mm。 */
function wallHM(zone: string, instant: number, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(instant);
}

describe('convertAt：指定时刻的跨城换算', () => {
  it('北京 09:00 → 东京 10:00、伦敦 01:00（同一天，冬季）', () => {
    const r = convertAt({
      fromZone: 'Asia/Shanghai',
      local: { year: 2026, month: 1, day: 15, hour: 9, minute: 0 },
      toZones: ['Asia/Tokyo', 'Europe/London'],
      lang: 'zh',
      fromName: '北京',
    });
    expect(r.sourceResolution).toBe('exact');
    expect(r.rows[0].time).toBe('10:00');
    expect(r.rows[0].dayDelta).toBe(0);
    expect(r.rows[1].time).toBe('01:00');
    // 独立核对 epoch：北京 09:00 = UTC 01:00
    expect(r.instant).toBe(Date.UTC(2026, 0, 15, 1, 0));
    expect(wallHM('Asia/Tokyo', r.instant, 'zh')).toBe('10:00');
  });

  it('北京 09:00 → 纽约前一天 20:00（跨日标注前一天）', () => {
    const r = convertAt({
      fromZone: 'Asia/Shanghai',
      local: { year: 2026, month: 1, day: 15, hour: 9, minute: 0 },
      toZones: ['America/New_York'],
      lang: 'zh',
      fromName: '北京',
      toNames: ['纽约'],
    });
    expect(r.rows[0].time).toBe('20:00');
    expect(r.rows[0].dayDelta).toBe(-1);
    expect(r.copyText).toContain('前一天');
  });

  it('半小时与 45 分偏移：新德里、查塔姆', () => {
    const r = convertAt({
      fromZone: 'UTC',
      local: { year: 2026, month: 6, day: 1, hour: 12, minute: 0 },
      toZones: ['Asia/Kolkata', 'Pacific/Chatham'],
      lang: 'en',
      fromName: 'UTC',
    });
    expect(r.rows[0].time).toBe('17:30');
    expect(r.rows[0].offsetMinutes).toBe(330);
    expect(r.rows[1].time).toBe('00:45');
    expect(r.rows[1].dayDelta).toBe(1);
    expect(wallHM('Pacific/Chatham', r.instant, 'en')).toBe('00:45');
  });

  it('春季缺口：纽约 02:30（不存在）被前推，sourceResolution=gap', () => {
    const r = convertAt({
      fromZone: 'America/New_York',
      local: { year: 2026, month: 3, day: 8, hour: 2, minute: 30 },
      toZones: ['UTC'],
      lang: 'zh',
      fromName: '纽约',
    });
    expect(r.sourceResolution).toBe('gap');
    expect(r.skippedMinutes).toBe(60);
  });

  it('秋季二义：纽约 01:30（出现两次）取较早，sourceResolution=ambiguous', () => {
    const r = convertAt({
      fromZone: 'America/New_York',
      local: { year: 2026, month: 11, day: 1, hour: 1, minute: 30 },
      toZones: ['UTC'],
      lang: 'zh',
      fromName: '纽约',
    });
    expect(r.sourceResolution).toBe('ambiguous');
    // 较早那次是 EDT（UTC-4）→ 05:30 UTC
    expect(wallHM('UTC', r.instant, 'en')).toBe('05:30');
  });

  it('对跖城市：北京 09:00 → 檀香山前一天 15:00', () => {
    const r = convertAt({
      fromZone: 'Asia/Shanghai',
      local: { year: 2026, month: 1, day: 15, hour: 9, minute: 0 },
      toZones: ['Pacific/Honolulu'],
      lang: 'zh',
      fromName: '北京',
    });
    // 北京 09:00 = UTC 01:00 = 檀香山前一天 15:00（UTC-10）
    expect(r.rows[0].time).toBe('15:00');
    expect(r.rows[0].dayDelta).toBe(-1);
  });

  it('可复制文本含源城、日期、各目标时刻与跨日标注', () => {
    const r = convertAt({
      fromZone: 'Asia/Shanghai',
      local: { year: 2026, month: 1, day: 15, hour: 9, minute: 0 },
      toZones: ['America/New_York', 'Europe/London'],
      lang: 'zh',
      fromName: '北京',
      toNames: ['纽约', '伦敦'],
    });
    expect(r.copyText).toContain('北京');
    expect(r.copyText).toContain('纽约');
    expect(r.copyText).toContain('前一天');
    expect(r.copyText.split('\n').length).toBe(3);
  });
});

describe('跨日标注', () => {
  it('两种语言的 -1/0/+1', () => {
    expect(dayLabel('zh', -1)).toBe('前一天');
    expect(dayLabel('zh', 0)).toBe('');
    expect(dayLabel('zh', 1)).toBe('次日');
    expect(dayLabel('en', -1)).toBe('previous day');
    expect(dayLabel('en', 1)).toBe('next day');
  });

  it('跨两天以上显示天数', () => {
    expect(dayLabel('zh', 2)).toBe('2 天后');
    expect(dayLabel('en', -2)).toBe('2 days before');
  });
});

describe('输入解析与回填', () => {
  it('合法输入解析成功', () => {
    expect(parseLocalInput('2026-12-09', '14:30')).toEqual({
      year: 2026, month: 12, day: 9, hour: 14, minute: 30,
    });
  });

  it('非法输入返回 null', () => {
    expect(parseLocalInput('2026-13-09', '14:30')).toBeNull();
    expect(parseLocalInput('2026-12-09', '25:00')).toBeNull();
    expect(parseLocalInput('garbage', '14:30')).toBeNull();
  });

  it('年份边界与 tz-core 的 1970–2200 完全一致', () => {
    expect(parseLocalInput('1969-12-31', '23:59')).toBeNull();
    expect(parseLocalInput('2201-01-01', '00:00')).toBeNull();
    expect(parseLocalInput('9999-12-31', '23:59')).toBeNull();
    expect(parseLocalInput('1970-01-01', '00:00')).not.toBeNull();
    expect(parseLocalInput('2200-12-31', '23:59')).not.toBeNull();
  });

  it('默认整点按源城市墙钟取，不按 UTC', () => {
    const instant = Date.UTC(2026, 11, 12, 16, 30);
    expect(currentHourInputValue('Asia/Shanghai', instant)).toBe('2026-12-13T00:00');
    expect(currentHourInputValue('UTC', instant)).toBe('2026-12-12T16:00');
  });

  it('回填值往返：输入时刻 → instant → 输入框值', () => {
    const local = { year: 2026, month: 6, day: 1, hour: 12, minute: 0 };
    const r = convertAt({
      fromZone: 'Asia/Tokyo', local, toZones: [], lang: 'zh', fromName: '东京',
    });
    expect(instantToInputValue(r.instant, 'Asia/Tokyo')).toBe('2026-06-01T12:00');
  });
});

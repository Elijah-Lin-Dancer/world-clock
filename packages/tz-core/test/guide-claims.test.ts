/**
 * 指南正文里的具体数字，必须与引擎算出来的一致。
 *
 * 这是铁律 1「绝不编数据」的落地：文案里写了「各 4 小时」「正好差 12 小时」，
 * 引擎就真得算出 4 小时、12 小时——不然页面上的表和正文自相矛盾。
 *
 * 三篇指南各钉一组：
 * - 北京 × 加拉加斯：工作时段零重叠 + 两段各 4 小时清醒窗口 + 时差恒定 12 小时
 * - 北京 × 伦敦：夏令时期间 2 小时、冬令时期间 1 小时
 * - 伦敦 × 纽约：错位期 5 小时、平时 4 小时
 */
import { describe, expect, it } from 'vitest';
import { findOverlap, formatGap, zonedAt, type WorkSpan } from '../src/index';

const WORK = { startMinute: 9 * 60, endMinute: 18 * 60 };
const AWAKE = { startMinute: 7 * 60, endMinute: 23 * 60 };

describe('指南正文的数字与引擎一致（铁律 1）', () => {
  it('北京 × 加拉加斯：工作时段零重叠', () => {
    for (const date of ['2026-03-29', '2026-07-15', '2026-12-09']) {
      const slots = findOverlap({
        zones: ['Asia/Shanghai', 'America/Caracas'],
        date,
        anchorZone: 'Asia/Shanghai',
        work: WORK,
      });
      expect(slots.length, date).toBe(0);
    }
  });

  it('北京 × 加拉加斯：清醒窗口每天两段，各 4 小时', () => {
    const date = '2026-12-09';
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'America/Caracas'],
      date,
      anchorZone: 'Asia/Shanghai',
      work: AWAKE,
    });
    expect(slots.length).toBe(2);
    for (const s of slots) {
      expect(s.minutes, `${date} 的某段清醒窗口不是 4 小时`).toBe(240);
    }
  });

  it('北京 × 加拉加斯：清醒窗口的两段分别落在「对方前一天」与「对方当天」', () => {
    const date = '2026-12-09';
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'America/Caracas'],
      date,
      anchorZone: 'Asia/Shanghai',
      work: AWAKE,
    });
    const caracasDays = slots.map((s) => {
      const c = s.locals.find((l) => l.zone === 'America/Caracas')!;
      return `${c.local.day}`;
    });
    // 锚点是 12-09，加拉加斯两段分别在 12-08 与 12-09
    expect(caracasDays.sort()).toEqual(['8', '9']);
  });

  it('北京 × 加拉加斯：时差恒定 12 小时（加拉加斯全年不实行夏令时）', () => {
    for (const date of ['2026-01-15', '2026-07-15', '2026-12-09']) {
      const at = Date.parse(`${date}T12:00:00Z`);
      const bj = zonedAt('Asia/Shanghai', at as never).utcOffsetMinutes;
      const cc = zonedAt('America/Caracas', at as never).utcOffsetMinutes;
      expect(bj - cc, date).toBe(720);
    }
  });

  it('北京 × 伦敦：夏令时 2 小时、冬令时 1 小时（指南②的正文数字）', () => {
    const jul = findOverlap({
      zones: ['Asia/Shanghai', 'Europe/London'],
      date: '2026-07-15',
      anchorZone: 'Asia/Shanghai',
      work: WORK,
    });
    const dec = findOverlap({
      zones: ['Asia/Shanghai', 'Europe/London'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: WORK,
    });
    expect(jul[0]!.minutes).toBe(120);
    expect(dec[0]!.minutes).toBe(60);
  });

  it('伦敦 × 纽约：错位期 5 小时、平时 4 小时（指南③的正文数字）', () => {
    const off = findOverlap({
      zones: ['Europe/London', 'America/New_York'],
      date: '2026-10-25',
      anchorZone: 'Europe/London',
      work: WORK,
    });
    const normal = findOverlap({
      zones: ['Europe/London', 'America/New_York'],
      date: '2026-12-09',
      anchorZone: 'Europe/London',
      work: WORK,
    });
    expect(off[0]!.minutes).toBe(300);
    expect(normal[0]!.minutes).toBe(240);
  });

  it('无重叠时的可复制文本提到「工作时段不重叠」与两段清醒窗口', () => {
    const spans: readonly WorkSpan[] = [
      {
        zone: 'Asia/Shanghai',
        start: { year: 2026, month: 12, day: 9, hour: 9, minute: 0 },
        end: { year: 2026, month: 12, day: 9, hour: 18, minute: 0 },
      },
      {
        zone: 'America/Caracas',
        start: { year: 2026, month: 12, day: 9, hour: 9, minute: 0 },
        end: { year: 2026, month: 12, day: 9, hour: 18, minute: 0 },
      },
    ];
    const awake = findOverlap({
      zones: ['Asia/Shanghai', 'America/Caracas'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: AWAKE,
    });
    const text = formatGap({ spans, awake, options: { locale: 'zh' } });
    expect(text).toContain('工作时段不重叠');
    expect(text).toContain('两边都醒着');
    // 两段都给，不替用户排除一段
    expect(text).toContain('4 小时');
  });
});

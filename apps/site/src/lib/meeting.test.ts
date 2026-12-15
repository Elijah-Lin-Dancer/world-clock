/**
 * 会议规划器数据层测试。
 *
 * 重叠窗口的正确性由 tz-core 的 findOverlap 测试保证；这里测的是**规划器自己加的那层**：
 * 时间轴投影（工作段落在 0–100 的正确位置）、跨日城市、可复制文本、.ics 格式。
 * 期望值用独立算的绝对时刻，不抄 model 自己的输出。
 */
import { describe, expect, it } from 'vitest';
import { meetingModel, buildIcs } from './meeting';
import { findOverlap } from '@world-clock/tz-core';

const work = { startMinute: 9 * 60, endMinute: 18 * 60 };

describe('meetingModel：时间轴与重叠', () => {
  it('轴 = 锚点城当日 00:00–次日 00:00（绝对 24h）', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Europe/London'],
      anchorZone: 'Asia/Shanghai', date: '2026-01-15', work, lang: 'zh',
    });
    // 北京 01-15 00:00 = UTC 01-14 16:00
    expect(m.axisStart).toBe(Date.UTC(2026, 0, 14, 16, 0));
    expect(m.axisEnd - m.axisStart).toBe(24 * 60 * 60 * 1000);
  });

  it('北京 9–18 点投影到 37.5%–75%', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Europe/London'],
      anchorZone: 'Asia/Shanghai', date: '2026-01-15', work, lang: 'zh',
    });
    const bj = m.rows[0];
    expect(bj.name).toBe('Asia/Shanghai');
    expect(bj.bands.length).toBe(1);
    expect(bj.bands[0].startPct).toBeCloseTo(37.5, 1); // 09:00 / 24h
    expect(bj.bands[0].endPct).toBeCloseTo(75, 1);      // 18:00 / 24h
    expect(bj.bands[0].label).toContain('09:00');
    expect(bj.bands[0].label).toContain('18:00');
  });

  it('伦敦工作段投影正确（UTC 0 时区，冬季 9–18）', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Europe/London'],
      anchorZone: 'Asia/Shanghai', date: '2026-01-15', work, lang: 'en',
      names: ['Beijing', 'London'],
    });
    const ld = m.rows[1];
    expect(ld.name).toBe('London');
    // 伦敦当天 09:00 UTC = 北京 17:00 → (17/24)=70.83%。
    // （轴上伦敦还跨了前一天，会多出一段 0–8.3%，所以取 startPct 最大的那段。）
    const todayBand = ld.bands.reduce((a, b) => (b.startPct > a.startPct ? b : a));
    expect(todayBand.startPct).toBeCloseTo((17 / 24) * 100, 0);
  });

  it('重叠窗口带可复制文本，且与 findOverlap 独立算的一致', () => {
    const zones = ['Asia/Shanghai', 'Europe/London'];
    const m = meetingModel({ zones, anchorZone: 'Asia/Shanghai', date: '2026-01-15', work, lang: 'zh' });
    const raw = findOverlap({ zones, date: '2026-01-15', anchorZone: 'Asia/Shanghai', work });
    expect(m.slots.length).toBe(raw.length);
    expect(raw.length).toBeGreaterThan(0);
    for (let i = 0; i < raw.length; i++) {
      expect(m.slots[i].minutes).toBe(raw[i].minutes);
      expect(m.slots[i].text).toContain('重叠');
      expect(m.slots[i].text).toContain('北京');
      expect(m.slots[i].text).toContain('伦敦');
    }
  });

  it('显式 names 时复制文本用用户选的城市，不写时区代表城', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Asia/Tokyo'], anchorZone: 'Asia/Shanghai',
      date: '2026-01-15', work, lang: 'zh', names: ['上海', '东京'],
    });
    expect(m.slots[0]?.text).toContain('上海');
    expect(m.slots[0]?.text).not.toContain('北京');
  });

  it('跨日城市：北京 × 檀香山有工作段且投影到轴上', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Pacific/Honolulu'],
      anchorZone: 'Asia/Shanghai', date: '2026-01-15', work, lang: 'zh',
    });
    // 檀香山工作段落在锚点轴上的某处（前一天下午的部分投影到 0–X%）
    const hi = m.rows[1];
    expect(hi.bands.length).toBeGreaterThan(0);
    for (const b of hi.bands) {
      expect(b.startPct).toBeGreaterThanOrEqual(0);
      expect(b.endPct).toBeLessThanOrEqual(100);
      expect(b.startPct).toBeLessThan(b.endPct);
    }
  });

  it('只有一座城时不产生重叠窗口', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai'], anchorZone: 'Asia/Shanghai', date: '2026-01-15', work, lang: 'zh',
    });
    expect(m.slots).toEqual([]);
    expect(m.bestIndex).toBe(-1);
    expect(m.awake).toEqual([]);
  });
});

describe('推荐窗口与当地时刻', () => {
  it('严格窗口里逐城给出当地起止，且都在工作时段', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Europe/London'], anchorZone: 'Asia/Shanghai',
      date: '2026-01-15', work, lang: 'en', names: ['Shanghai', 'London'],
    });
    expect(m.slots).toHaveLength(1);
    const people = m.slots[0]!.people;
    expect(people.map((p) => p.name)).toEqual(['Shanghai', 'London']);
    // UTC 09:00–10:00：上海 17:00–18:00，伦敦 09:00–10:00
    expect(people[0]!.startHM).toBe('17:00');
    expect(people[0]!.endHM).toBe('18:00');
    expect(people[1]!.startHM).toBe('09:00');
    expect(people[1]!.endHM).toBe('10:00');
    for (const p of people) expect(p.inWorkHours).toBe(true);
  });

  it('单一窗口时推荐它就是唯一一段', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Europe/London'], anchorZone: 'Asia/Shanghai',
      date: '2026-01-15', work, lang: 'en', names: ['Shanghai', 'London'],
    });
    expect(m.slots).toHaveLength(1);
    expect(m.bestIndex).toBe(0);
  });

  it('工作时间碰不上时给出清醒时段兜底，并标出谁不在上班', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'America/Sao_Paulo'], anchorZone: 'Asia/Shanghai',
      date: '2026-01-15', work, lang: 'en', names: ['Shanghai', 'São Paulo'],
    });
    expect(m.slots).toEqual([]);
    expect(m.bestIndex).toBe(-1);
    expect(m.awake.length).toBeGreaterThan(0);
    expect(m.awake[0]!.people.some((p) => !p.inWorkHours)).toBe(true);
    // 兜底列表也按「在上班的人更多 → 更长 → 更早」排序
    const inWork = (s: (typeof m.awake)[number]): number => s.people.filter((p) => p.inWorkHours).length;
    for (let i = 1; i < m.awake.length; i++) {
      expect(inWork(m.awake[i - 1]!)).toBeGreaterThanOrEqual(inWork(m.awake[i]!));
    }
  });
});

describe('.ics 导出', () => {
  it('每个重叠窗口生成一个 VEVENT，UTC 时间与标题正确', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Europe/London'], anchorZone: 'Asia/Shanghai',
      date: '2026-01-15', work, lang: 'zh', names: ['北京', '伦敦'],
    });
    expect(m.ics).toContain('BEGIN:VCALENDAR');
    expect(m.ics).toContain('VERSION:2.0');
    expect(m.ics).toContain('BEGIN:VEVENT');
    // 长标题会按 RFC 5545 折行，先还原再断言完整摘要
    expect(m.ics.replace(/\r\n /g, '')).toContain('SUMMARY:北京 × 伦敦 重叠工作时段');
    expect(m.ics).toContain('DTSTART:');
    expect(m.ics).toContain('DTEND:');
    expect(m.ics.endsWith('END:VCALENDAR')).toBe(true);
    // 时间用 Z（UTC）结尾
    expect(m.ics).toMatch(/DTSTART:\d{8}T\d{6}Z/);
  });

  it('英文站点导出英文标题，不夹中文', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Europe/London'], anchorZone: 'Asia/Shanghai',
      date: '2026-01-15', work, lang: 'en', names: ['Shanghai', 'London'],
    });
    const unfolded = m.ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('SUMMARY:Shanghai × London overlapping work hours');
    expect(m.ics).not.toContain('重叠');
  });

  it('每行不超过 75 个 UTF-8 字节（RFC 5545 折行）', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'America/Sao_Paulo', 'Europe/London'],
      anchorZone: 'Asia/Shanghai', date: '2026-01-15', work, lang: 'en',
      names: ['Shanghai', 'São Paulo', 'London'],
    });
    const encoder = new TextEncoder();
    for (const line of m.ics.split('\r\n')) {
      expect(encoder.encode(line).length, `超长行：${line}`).toBeLessThanOrEqual(75);
    }
  });

  it('空窗口只出空日历（无 VEVENT）', () => {
    const ics = buildIcs([], ['北京', '伦敦']);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).not.toContain('VEVENT');
  });
});

describe('meetingModel：午休 / 公平性 / 假期 / DST', () => {
  it('午休把工作段和重叠窗口都切成两截', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Asia/Tokyo'],
      anchorZone: 'Asia/Shanghai',
      date: '2026-12-09',
      work: { ...work, lunchStartMinute: 12 * 60, lunchEndMinute: 13 * 60 },
      lang: 'zh',
    });
    expect(m.rows[0]!.bands.length).toBe(2);
    expect(m.slots.length).toBe(2);
  });

  it('最佳窗口给出谁最吃亏、谁最轻松', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'America/New_York'],
      anchorZone: 'Asia/Shanghai',
      date: '2026-12-09',
      work,
      lang: 'zh',
      names: ['北京', '纽约'],
    });
    expect(m.fairness).not.toBeNull();
    expect(m.fairness!.hardest.length).toBeGreaterThan(0);
    expect(m.fairness!.hardestMinutes).toBeGreaterThanOrEqual(m.fairness!.easiestMinutes);
  });

  it('固定日期假期会标出来', () => {
    const m = meetingModel({
      zones: ['Europe/London', 'America/New_York'],
      anchorZone: 'Europe/London',
      date: '2026-12-25',
      work,
      lang: 'zh',
      names: ['伦敦', '纽约'],
    });
    expect(m.holidays.map((h) => h.name)).toEqual(['伦敦', '纽约']);
  });

  it('14 天内的 DST 切换会标出来', () => {
    const m = meetingModel({
      zones: ['America/New_York', 'America/Chicago'],
      anchorZone: 'America/New_York',
      date: '2026-03-08',
      work,
      lang: 'zh',
      names: ['纽约', '芝加哥'],
    });
    expect(m.dstWarnings.length).toBeGreaterThan(0);
    expect(m.dstWarnings[0]!.facts.range).toContain(':');
  });
});

describe('meetingModel：未来 7 天', () => {
  it('给出未来 3 天的最佳窗口，且日期递增', () => {
    const m = meetingModel({
      zones: ['Asia/Shanghai', 'Asia/Singapore'],
      anchorZone: 'Asia/Shanghai',
      date: '2026-12-15',
      work,
      lang: 'zh',
    });
    expect(m.upcoming.length).toBeGreaterThan(0);
    expect(m.upcoming.length).toBeLessThanOrEqual(3);
    for (const u of m.upcoming) expect(u.date > '2026-12-15').toBe(true);
  });
});

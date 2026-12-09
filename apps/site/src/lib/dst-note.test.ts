import { describe, expect, it } from 'vitest';
import { nextTransition } from '@world-clock/tz-core';
import { dstTransitionFacts } from './dst-note';

/**
 * 夏令时切换提示。
 *
 * 这段提示要回答一个问题：**约的那天会不会出事**。
 * 回拨那天有一小时会走两次，前跳那天有一小时根本不存在——
 * 两种都说错（差一小时、差一天）都会让会议定错。
 */

function factsOf(zone: string, from: number, locale: 'zh' | 'en' = 'zh') {
  const t = nextTransition(zone, from);
  if (!t) throw new Error(`expected a transition for ${zone}`);
  return dstTransitionFacts({ zone, transition: t, locale });
}

describe('dstTransitionFacts · 回拨（那一小时走两次）', () => {
  it('伦敦 2026-10-25：01:00–02:00 走两次', () => {
    const facts = factsOf('Europe/London', Date.UTC(2026, 9, 1));
    expect(facts.backwards).toBe(true);
    expect(facts.hours).toBe('1');
    expect(facts.range).toBe('01:00–02:00');
    expect(facts.date).toBe('10月25日');
  });

  it('英文用英文月份缩写', () => {
    const facts = factsOf('Europe/London', Date.UTC(2026, 9, 1), 'en');
    expect(facts.date).toBe('Oct 25');
    expect(facts.city).toBe('London');
  });

  it('圣地亚哥回拨跨过午夜，区间两端要带日期', () => {
    // 智利是 24:00 → 23:00，重复的是前一天深夜到当天零点
    const facts = factsOf('America/Santiago', Date.UTC(2026, 3, 1));
    expect(facts.backwards).toBe(true);
    expect(facts.range).toBe('04-04 23:00–04-05 00:00');
    expect(facts.date).toBe('4月4日');
  });
});

describe('dstTransitionFacts · 前跳（那一小时不存在）', () => {
  it('纽约 2026-03-08：02:00–03:00 不存在', () => {
    const facts = factsOf('America/New_York', Date.UTC(2026, 2, 1));
    expect(facts.backwards).toBe(false);
    expect(facts.range).toBe('02:00–03:00');
    expect(facts.date).toBe('3月8日');
  });

  it('奥克兰也是 02:00 → 03:00', () => {
    const facts = factsOf('Pacific/Auckland', Date.UTC(2026, 8, 1));
    expect(facts.backwards).toBe(false);
    expect(facts.range).toBe('02:00–03:00');
  });
});

describe('dstTransitionFacts · 非整点切换', () => {
  it('豪勋爵岛只拨 30 分钟，小时数不能写成 1', () => {
    const facts = factsOf('Australia/Lord_Howe', Date.UTC(2026, 3, 1));
    expect(facts.hours).toBe('0.5');
    expect(facts.range).toBe('01:30–02:00');
  });
});

describe('dstTransitionFacts · 不变量', () => {
  const zones: readonly string[] = [
    'Europe/London',
    'America/New_York',
    'Australia/Lord_Howe',
    'America/Santiago',
    'Pacific/Auckland',
    'Asia/Shanghai',
    'Asia/Tehran',
  ];

  for (const zone of zones) {
    it(`${zone}：区间长度必须等于偏移变化量`, () => {
      const t = nextTransition(zone, Date.UTC(2026, 0, 1));
      if (!t) return; // 不实行夏令时的地区没有切换，跳过
      const facts = dstTransitionFacts({ zone, transition: t, locale: 'zh' });
      const minutes = (time: string): number => {
        const [h, m] = time.split(':').map(Number);
        return (h ?? 0) * 60 + (m ?? 0);
      };
      // 区间两端是墙钟；跨午夜时终点比起点小，要绕回 24 小时
      let delta = Math.abs(minutes(facts.to) - minutes(facts.from));
      if (facts.crossesMidnight) delta = 1440 - delta;
      expect(delta).toBe(Math.abs(t.offsetAfter - t.offsetBefore));
    });
  }
});

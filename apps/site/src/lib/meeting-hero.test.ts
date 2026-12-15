/**
 * 推荐卡 HTML 的单元测试。
 *
 * 这里只钉住「拼装」这一层：文案占位符、转义、琥珀色标记、其他窗口列表。
 * 数据层（谁被推荐、当地时刻算得对不对）在 meeting.test.ts 里测。
 */
import { describe, expect, it } from 'vitest';
import { durationText, heroHtml, otherWindowsHtml } from './meeting-hero';
import type { MeetingSlot } from './meeting';

const tr = (key: string): string => ({
  'meeting.durationHm': '{h}h {m}m',
  'meeting.durationH': '{h}h',
  'meeting.durationM': '{m}m',
  'meeting.recommend': 'Recommend this slot',
  'meeting.recommended': '★ Recommended',
  'meeting.outsideWork': 'outside work hours',
  'meeting.outsideWorkNote': 'Amber times are not fully inside that city’s work hours.',
  'meeting.othersTitle': 'Other windows',
}[key] ?? key);

const base: MeetingSlot = {
  minutes: 300,
  text: 'paste text',
  startPct: 54,
  endPct: 75,
  start: 0,
  end: 1,
  people: [
    { zone: 'Asia/Shanghai', name: 'Beijing', startHM: '13:00', endHM: '18:00', nextDay: false, inWorkHours: true, burden: 'none', burdenMinutes: 0 },
    { zone: 'America/Sao_Paulo', name: 'São Paulo', startHM: '02:00', endHM: '07:00', nextDay: false, inWorkHours: true, burden: 'none', burdenMinutes: 0 },
  ],
};

describe('durationText', () => {
  it('整小时、分钟、时分三种写法', () => {
    expect(durationText(300, tr)).toBe('5h');
    expect(durationText(45, tr)).toBe('45m');
    expect(durationText(90, tr)).toBe('1h 30m');
  });
});

describe('heroHtml', () => {
  it('大时间是锚点城时刻，并列出每座城市的当地起止', () => {
    const html = heroHtml(base, { tr, kicker: 'Best window', note: 'note', picked: false, index: 0, interactive: true });
    expect(html).toContain('13:00–18:00');
    expect(html).toContain('Beijing');
    expect(html).toContain('São Paulo');
    expect(html).toContain('5h');
    expect(html).toContain('data-i="0"');
    expect(html).toContain('Recommend this slot');
  });

  it('城市名与文案都转义，不把标记拼进 HTML', () => {
    const slot: MeetingSlot = {
      ...base,
      people: [{ ...base.people[0]!, name: '<script>x</script>' }, base.people[1]!],
    };
    const html = heroHtml(slot, { tr, kicker: 'K', note: 'n', picked: false, index: 0, interactive: false });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('有城市不在工作时段时标琥珀色并给出说明', () => {
    const slot: MeetingSlot = {
      ...base,
      people: [base.people[0]!, { ...base.people[1]!, inWorkHours: false }],
    };
    const html = heroHtml(slot, { tr, kicker: 'K', note: 'n', picked: false, index: 0, interactive: false });
    expect(html).toContain('mt-chip-off');
    expect(html).toContain('not fully inside');
    // 服务端静态渲染不带按钮，避免无 JS 时出现点不动的控件
    expect(html).not.toContain('<button');
  });
});

describe('otherWindowsHtml', () => {
  it('排除推荐的那一段，剩下的按时长列成一行一个', () => {
    const second: MeetingSlot = { ...base, minutes: 60, people: [base.people[1]!, base.people[0]!] };
    const html = otherWindowsHtml([base, second], 0, { tr, interactive: true });
    expect(html).toContain('Other windows');
    expect(html).toContain('data-i="1"');
    expect(html).not.toContain('data-i="0"');
    expect(html).toContain('02:00–07:00');
    expect(html).toContain('1h');
  });

  it('只有一段时整块为空', () => {
    expect(otherWindowsHtml([base], 0, { tr, interactive: true })).toBe('');
  });
});
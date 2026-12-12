import { describe, expect, it } from 'vitest';
import { findOverlap, formatGap, type OverlapSlot, type WorkSpan } from '../src/index';

/**
 * 无重叠时的可复制文本。
 *
 * 这组用例存在的理由：这段文本是产品在「算不出结果」时唯一能给的东西。
 * 它一旦退化回「没有重叠」四个字，用户就白来一趟——而且没有任何报错会提醒我们。
 */

const AWAKE = { startMinute: 7 * 60, endMinute: 23 * 60 };
const WORK = { startMinute: 9 * 60, endMinute: 18 * 60 };

const span = (zone: string): WorkSpan => ({
  zone,
  start: { year: 2026, month: 12, day: 9, hour: 9, minute: 0 },
  end: { year: 2026, month: 12, day: 9, hour: 18, minute: 0 },
});

/** 北京 × 圣保罗：差 11 小时，9–18 永远碰不上，是本功能的主场景。 */
const BEIJING_SAOPAULO: WorkSpan[] = [span('Asia/Shanghai'), span('America/Sao_Paulo')];

function awakeSlots(zones: readonly string[]): OverlapSlot[] {
  return [
    ...findOverlap({
      zones: [...zones],
      date: '2026-12-09',
      anchorZone: zones[0]!,
      work: AWAKE,
    }),
  ];
}

describe('formatGap · 三行结构', () => {
  it('确实是零重叠——用例前提不成立就没意义', () => {
    const slots = findOverlap({
      zones: ['Asia/Shanghai', 'America/Sao_Paulo'],
      date: '2026-12-09',
      anchorZone: 'Asia/Shanghai',
      work: WORK,
    });
    expect(slots).toHaveLength(0);
  });

  it('同 zone 不同城：names 注入后写上海，不写代表城北京', () => {
    const text = formatGap({
      spans: BEIJING_SAOPAULO,
      awake: awakeSlots(['Asia/Shanghai', 'America/Sao_Paulo']),
      options: { locale: 'zh', names: ['上海', '圣保罗'] },
    });
    expect(text).toContain('按上海的时间');
    expect(text).not.toContain('北京');
  });

  it('中文输出：日期星期 + 同一时间轴上的错开量 + 两段可行窗口', () => {
    const text = formatGap({
      spans: BEIJING_SAOPAULO,
      awake: awakeSlots(['Asia/Shanghai', 'America/Sao_Paulo']),
      options: { locale: 'zh' },
    });
    expect(text).toBe(
      [
        '2026-12-09（周三）工作时段不重叠',
        '按北京的时间：09:00–18:00 北京 / 20:00–次日 05:00 圣保罗',
        '两边都醒着（任选其一）：',
        '  07:00–10:00 北京，前一天 20:00–23:00 圣保罗（3 小时）',
        '  18:00–23:00 北京，07:00–12:00 圣保罗（5 小时）',
      ].join('\n'),
    );
  });

  it('英文输出用 (+1d)/(-1d) 标日期偏移，括号为半角', () => {
    const text = formatGap({
      spans: BEIJING_SAOPAULO,
      awake: awakeSlots(['Asia/Shanghai', 'America/Sao_Paulo']),
      options: { locale: 'en' },
    });
    expect(text).toBe(
      [
        '2026-12-09 (Wed) no overlapping work hours',
        'In Beijing time: 09:00–18:00 Beijing / 20:00–05:00 (+1d) São Paulo',
        'Both awake (pick one):',
        '  07:00–10:00 Beijing, 20:00–23:00 (-1d) São Paulo (3h)',
        '  18:00–23:00 Beijing, 07:00–12:00 São Paulo (5h)',
      ].join('\n'),
    );
    expect(text).not.toMatch(/[（）]/);
  });

  it('绝不把两城的本地墙钟并列——那样看起来像毫无差别', () => {
    const text = formatGap({
      spans: BEIJING_SAOPAULO,
      awake: [],
      options: { locale: 'zh' },
    });
    // 圣保罗自己的上班时间也是 9–18，直接并列会出现两次「09:00–18:00」
    expect(text.match(/09:00–18:00/g)).toHaveLength(1);
  });

  it('没有清醒窗口时如实说，不编一个假时段', () => {
    const text = formatGap({ spans: BEIJING_SAOPAULO, awake: [], options: { locale: 'zh' } });
    expect(text).toContain('三天内没有双方都醒着的时段');
    expect(text.split('\n')).toHaveLength(3);
  });

  it('只有一个时段也能输出（不会因为缺参照而抛错）', () => {
    const text = formatGap({ spans: [span('Asia/Shanghai')], awake: [], options: { locale: 'zh' } });
    expect(text).toContain('09:00–18:00 北京');
  });

  it('空 spans 直接抛错——返回空字符串会让 UI 显示一个空白的可复制区域', () => {
    expect(() => formatGap({ spans: [], awake: [], options: { locale: 'zh' } })).toThrow(RangeError);
  });
});

describe('formatGap · 清醒窗口的普遍性', () => {
  /**
   * 「7:00–23:00 两边各 16h，任意两时区差 ≤26h，交集必然非空」——
   * 这个断言是整个 fallback 的地基。若哪天它不成立，UI 会退化成
   * 「没有共同清醒时段」，用户就真的没有任何可复制的东西了。
   */
  const pairs: readonly (readonly [string, string])[] = [
    ['Asia/Shanghai', 'America/Sao_Paulo'],
    ['Pacific/Kiritimati', 'Pacific/Midway'], // UTC+14 与 UTC−11，全球最大差
    ['Pacific/Auckland', 'America/Los_Angeles'],
    ['Asia/Kathmandu', 'America/St_Johns'], // +5:45 与 −3:30，都不是整点
    ['Europe/London', 'Australia/Lord_Howe'], // 后者有 30 分钟夏令时
    ['Asia/Shanghai', 'Pacific/Honolulu'],
  ];

  for (const [a, b] of pairs) {
    it(`${a} × ${b} 一定存在共同清醒时段`, () => {
      expect(awakeSlots([a, b]).length).toBeGreaterThan(0);
    });
  }
});

import { describe, expect, it } from 'vitest';
import { findOverlap, formatSlot } from '../src/index';
import type { OverlapSlot } from '../src/index';

const WORK = { startMinute: 9 * 60, endMinute: 18 * 60 };

function slotOf(zones: string[], date = '2026-12-09', work = WORK): OverlapSlot {
  const slots = findOverlap({
    zones,
    date,
    anchorZone: zones[0],
    work,
  });
  const first = slots[0];
  if (!first) throw new Error('expected a slot');
  return first;
}

describe('formatSlot · paste 格式（ADR 0003 决策 6 冻结）', () => {
  it('中文输出与冻结示例同构，含日期/星期/两地起止/时长', () => {
    const text = formatSlot(slotOf(['Asia/Shanghai', 'Asia/Tokyo']), {
      locale: 'zh',
      style: 'paste',
    });
    expect(text).toBe('2026-12-09（周三）09:00–17:00 北京 / 10:00–18:00 东京（重叠 8 小时）');
  });

  it('英文输出用 en-US 的星期缩写与 h/m 时长', () => {
    const text = formatSlot(slotOf(['Asia/Shanghai', 'Asia/Tokyo']), {
      locale: 'en',
      style: 'paste',
    });
    expect(text).toBe('2026-12-09 (Wed) 09:00–17:00 Beijing / 10:00–18:00 Tokyo (8h overlap)');
  });

  it('绝不输出裸时间：结果必须同时包含城市名与重叠时长', () => {
    const text = formatSlot(slotOf(['Asia/Shanghai', 'Asia/Tokyo']), {
      locale: 'zh',
      style: 'paste',
    });
    expect(text).toContain('北京');
    expect(text).toContain('东京');
    expect(text).toContain('重叠');
    expect(text.split(' ').length).toBeGreaterThan(3);
  });

  it('同 zone 不同城：names 注入后写用户选的上海，不写代表城北京', () => {
    const text = formatSlot(slotOf(['Asia/Shanghai', 'Asia/Tokyo']), {
      locale: 'zh',
      style: 'paste',
      names: ['上海', '东京'],
    });
    expect(text).toContain('上海');
    expect(text).toContain('东京');
    expect(text).not.toContain('北京');
  });

  it('非整数小时的重叠时长用「小时 + 分钟」表达', () => {
    const text = formatSlot(slotOf(['Asia/Shanghai', 'Asia/Kathmandu']), {
      locale: 'zh',
      style: 'paste',
    });
    expect(text).toBe(
      '2026-12-09（周三）11:15–18:00 北京 / 09:00–15:45 加德满都（重叠 6 小时 45 分钟）',
    );
  });
});

describe('formatSlot · short 与 full', () => {
  it('short 只给首个时区的开始时刻，用于地球悬停', () => {
    const text = formatSlot(slotOf(['Asia/Shanghai', 'Asia/Tokyo']), {
      locale: 'zh',
      style: 'short',
    });
    expect(text).toBe('09:00');
  });

  it('full 附带 UTC 偏移，冬令时两地都不标 DST', () => {
    const text = formatSlot(slotOf(['Asia/Shanghai', 'Asia/Tokyo']), {
      locale: 'zh',
      style: 'full',
    });
    expect(text).toBe(
      '2026-12-09（周三）09:00–17:00 北京（UTC+8）/ 10:00–18:00 东京（UTC+9）（重叠 8 小时）',
    );
  });

  it('full 在夏令时期间标出 DST', () => {
    const text = formatSlot(slotOf(['Europe/London', 'Europe/Paris'], '2026-06-15'), {
      locale: 'en',
      style: 'full',
    });
    expect(text).toContain('DST');
    expect(text).toContain('UTC+1');
  });
});

describe('formatSlot · 城市名回退', () => {
  it('字典未收录时用 IANA 末段，下划线转空格', () => {
    const text = formatSlot(
      slotOf(['America/Argentina/Buenos_Aires', 'America/Sao_Paulo']),
      { locale: 'en', style: 'paste', timeZoneLabel: 'city' },
    );
    expect(text).toContain('Buenos Aires');
    expect(text).toContain('São Paulo');
  });

  it('timeZoneLabel=iana 时显示完整时区名', () => {
    const text = formatSlot(slotOf(['Asia/Shanghai', 'Asia/Tokyo']), {
      locale: 'zh',
      style: 'paste',
      timeZoneLabel: 'iana',
    });
    expect(text).toContain('Asia/Shanghai');
    expect(text).toContain('Asia/Tokyo');
  });
});

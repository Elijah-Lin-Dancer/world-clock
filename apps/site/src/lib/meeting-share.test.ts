/**
 * meeting-share 的期望值全部走独立路径：墙钟用 Intl.DateTimeFormat 直接格式化，
 * 相交判定用手工区间运算，不用被测函数自己的输出。
 */
import { describe, expect, it } from 'vitest';
import { parsePick, shareQuery, visitorView } from './meeting-share';

/** 用 Intl 独立取某时区的墙钟字段（与 tz-core 的 zonedAt 完全不同路径）。 */
function intlParts(zone: string, instant: number): { hm: string; date: string } {
  const d = new Date(instant);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
  return { hm: `${parts.hour}:${parts.minute}`, date: `${parts.year}-${parts.month}-${parts.day}` };
}

const work918 = { startMinute: 540, endMinute: 1080 };

describe('visitorView', () => {
  // 北京 2026-01-15 17:00–18:00 = UTC 09:00–10:00， London 同窗口 = 09:00–10:00（冬令时 UTC+0）
  const bjSlot = { start: Date.UTC(2026, 0, 15, 9, 0), end: Date.UTC(2026, 0, 15, 10, 0) };

  it('伦敦访客：09:00–10:00，正落在 9–18 工作时段内 → ok', () => {
    const v = visitorView(bjSlot, 'Europe/London', work918);
    const s = intlParts('Europe/London', bjSlot.start);
    expect(v.startHM).toBe(s.hm);
    expect(v.startDate).toBe(s.date);
    // 终点直接取 slot.end 的墙钟：10:00 整点收口
    expect(v.endHM).toBe('10:00');
    expect(v.withinWork).toBe(true);
    expect(v.verdict).toBe('ok');
  });

  it('纽约访客（UTC-5）：凌晨 04:00–05:00 → 不在工作时段，判 early', () => {
    const v = visitorView(bjSlot, 'America/New_York', work918);
    const s = intlParts('America/New_York', bjSlot.start);
    expect(v.startHM).toBe(s.hm); // 04:00
    expect(s.hm).toBe('04:00'); // 期望值本身核对，防两个错相消
    expect(v.withinWork).toBe(false);
    expect(v.verdict).toBe('early');
  });

  it('檀香山访客（UTC-10）：前一天 23:00–次日 00:00 → 晚于下班，判 late，终点跨到次日 00:00', () => {
    const v = visitorView(bjSlot, 'Pacific/Honolulu', work918);
    const s = intlParts('Pacific/Honolulu', bjSlot.start);
    expect(s.hm).toBe('23:00');
    expect(v.startHM).toBe('23:00');
    expect(v.endHM).toBe('00:00');
    expect(v.startDate).not.toBe(v.endDate);
    expect(v.withinWork).toBe(false);
    expect(v.verdict).toBe('late');
  });

  it('迪拜访客（UTC+4）：13:00–14:00 → 在工作时段内', () => {
    const v = visitorView(bjSlot, 'Asia/Dubai', work918);
    expect(intlParts('Asia/Dubai', bjSlot.start).hm).toBe('13:00');
    expect(v.startHM).toBe('13:00');
    expect(v.endHM).toBe('14:00');
    expect(v.verdict).toBe('ok');
  });

  it('访客自定义工作时段 6–12：迪拜 13:00–14:00 → 不相交且判 late', () => {
    const v = visitorView(bjSlot, 'Asia/Dubai', { startMinute: 360, endMinute: 720 });
    expect(v.withinWork).toBe(false);
    expect(v.verdict).toBe('late');
  });

  it('访客工作时段 6–12：纽约 04:00–05:00 → early（早于 6 点上班）', () => {
    const v = visitorView(bjSlot, 'America/New_York', { startMinute: 360, endMinute: 720 });
    expect(v.verdict).toBe('early');
  });

  it('整点边界：时段 18:00–19:00 恰在访客工作 9–18 收口之后 → 交集为空判 late', () => {
    // 北京 2026-01-16 02:00–03:00 = UTC 前一日 18:00–19:00；伦敦工作段收在 18:00
    const slot = { start: Date.UTC(2026, 0, 15, 18, 0), end: Date.UTC(2026, 0, 15, 19, 0) };
    const v = visitorView(slot, 'Europe/London', work918);
    expect(v.withinWork).toBe(false);
    expect(v.verdict).toBe('late');
  });

  it('整点边界：时段恰好压在上班起点 17:00–18:00 → 与 9–18 有交集判 ok', () => {
    const slot = { start: Date.UTC(2026, 0, 15, 17, 0), end: Date.UTC(2026, 0, 15, 18, 0) };
    const v = visitorView(slot, 'Europe/London', work918);
    expect(v.withinWork).toBe(true);
    expect(v.verdict).toBe('ok');
  });

  it('跨到上班前的 05:00–10:00：有交集但没整段落在工作时段 → partial', () => {
    const slot = { start: Date.UTC(2026, 0, 15, 5, 0), end: Date.UTC(2026, 0, 15, 10, 0) };
    const v = visitorView(slot, 'Europe/London', work918);
    expect(v.withinWork).toBe(true);
    expect(v.fullyWithin).toBe(false);
    expect(v.verdict).toBe('partial');
  });
});

describe('shareQuery / parsePick', () => {
  it('shareQuery 写出全部状态参数，parsePick 能原样读回', () => {
    const q = shareQuery({
      zones: ['Asia/Shanghai', 'Europe/London'],
      date: '2026-01-15',
      work: { startHour: 9, endHour: 18 },
      pick: 2,
    });
    expect(q).toContain('zones=Asia%2FShanghai%2CEurope%2FLondon');
    expect(q).toContain('date=2026-01-15');
    expect(q).toContain('work=9-18');
    expect(q).toContain('pick=2');
    const p = new URLSearchParams(q);
    expect(parsePick(p.get('pick'), 3)).toBe(2);
  });

  it('parsePick 拒绝非数字、负数与越界', () => {
    expect(parsePick(null, 3)).toBeNull();
    expect(parsePick('x', 3)).toBeNull();
    expect(parsePick('-1', 3)).toBeNull();
    expect(parsePick('3', 3)).toBeNull();
    expect(parsePick('99', 3)).toBeNull();
    expect(parsePick('0', 0)).toBeNull();
  });
});

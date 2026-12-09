/**
 * 「场景表里的数字随日期变（不是写死的）」——ADR 0011 验收判据 7。
 *
 * 这条判据用**具体数值**钉住，而不是「跑两次看不一样」：
 * 数字必须是**算出来的**那些值，改了算法这些断言就得跟着变。
 * 期望值取自 tz-core 自己的真实输出（同一份引擎，同一批 IANA 数据），
 * 不是手写猜的——手写期望值最容易写出「看起来对其实没算过」的断言。
 *
 * 为什么放在 tz-core 而不是 site：这里验的是**引擎**对日期敏感，
 * site 的场景表只是把引擎的结果摆到页面上。
 */
import { describe, expect, it } from 'vitest';
import { findOverlap, formatSlot } from '../src/index';

const WORK = { startMinute: 9 * 60, endMinute: 18 * 60 };

function slotsFor(a: string, b: string, date: string) {
  return findOverlap({ zones: [a, b], date, anchorZone: a, work: WORK });
}

/** 重叠窗口的分钟数（无重叠时为 0）。 */
function minutes(a: string, b: string, date: string): number {
  const slots = slotsFor(a, b, date);
  return slots.length ? slots[0]!.minutes : 0;
}

describe('场景表 · 答案随日期变（ADR 0011 判据 7）', () => {
  it('北京 × 伦敦：伦敦夏令时期间重叠 2 小时，冬令时期间 1 小时', () => {
    // 伦敦 BST（UTC+1）期间，北京 09:00 = 伦敦 10:00 → 窗口 16:00–18:00（2 小时）
    expect(minutes('Asia/Shanghai', 'Europe/London', '2026-07-15')).toBe(120);
    // 伦敦 GMT（UTC+0）期间，北京 09:00 = 伦敦 01:00 → 窗口 17:00–18:00（1 小时）
    expect(minutes('Asia/Shanghai', 'Europe/London', '2026-12-09')).toBe(60);
  });

  it('伦敦 × 纽约：错位期（美国先回拨）时差 5 小时、重叠 5 小时，其余 4 小时', () => {
    // 2026-10-25 美国先回拨（EDT→EST），伦敦还没切 → 差 5 小时
    expect(minutes('Europe/London', 'America/New_York', '2026-10-25')).toBe(300);
    // 2026-11-01 伦敦也回拨了 → 回到差 4 小时
    expect(minutes('Europe/London', 'America/New_York', '2026-11-01')).toBe(240);
    expect(minutes('Europe/London', 'America/New_York', '2026-12-09')).toBe(240);
  });

  it('北京 × 纽约：全年工作时段零重叠（时差 12–13 小时完全错开）', () => {
    for (const date of ['2026-03-29', '2026-07-15', '2026-10-25', '2026-12-09']) {
      expect(minutes('Asia/Shanghai', 'America/New_York', date), date).toBe(0);
    }
  });

  it('北京 × 洛杉矶：只有冬季有 1 小时窗口，且落在洛杉矶的「前一天」', () => {
    expect(minutes('Asia/Shanghai', 'America/Los_Angeles', '2026-07-15')).toBe(0);
    expect(minutes('Asia/Shanghai', 'America/Los_Angeles', '2026-12-09')).toBe(60);
    // 窗口必须跨日标注（洛杉矶还在前一天），这正是 ADR 0010 决策 6 修订的那条
    const text = formatSlot(slotsFor('Asia/Shanghai', 'America/Los_Angeles', '2026-12-09')[0]!, {
      locale: 'zh',
      style: 'paste',
    });
    expect(text).toContain('前一天');
  });

  it('同一对城市在不同基准日的窗口起点不同（不是写死的文本）', () => {
    const jul = slotsFor('Asia/Shanghai', 'Europe/London', '2026-07-15')[0]!;
    const dec = slotsFor('Asia/Shanghai', 'Europe/London', '2026-12-09')[0]!;
    expect(jul.start).not.toBe(dec.start);

    // 比较**本地钟面**上的起点，不是绝对时刻：
    // 两个基准日相隔 137 天，绝对时刻当然差得远（约 147 天），
    // 有意义的是「窗口在锚点的墙上时间挪了 1 小时」（伦敦回拨 1 小时所致）。
    const julLocal = jul.locals.find((l) => l.zone === 'Asia/Shanghai')!;
    const decLocal = dec.locals.find((l) => l.zone === 'Asia/Shanghai')!;
    expect(julLocal.local.hour).toBe(16);
    expect(decLocal.local.hour).toBe(17);
    expect(decLocal.local.minute).toBe(julLocal.local.minute);
  });
});

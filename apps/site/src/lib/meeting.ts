/**
 * 会议时段规划器的数据层。
 *
 * 与首页的关系：首页只找「下一次重叠」，会议规划器要的是**一整张可比的表**——
 * 每座城市的工作时段投影到同一条绝对时间轴，重叠窗口高亮，逐段可复制，
 * 还能导出成 .ics 日历。核心仍然复用 `tz-core` 的 `findOverlap`（精确区间求交），
 * 不自己重算重叠，避免两处语义漂移。
 *
 * 时间轴语义：X 轴 = 锚点城市在所选日期的 00:00–24:00（**绝对时间窗口**）。
 * 对方城市的工作段若落在锚点的前一天（北京上午 = 檀香山前一天下午），
 * 照样投影到这条轴上——轴是绝对的，所以跨日段的相对位置是正确的。
 */
import {
  asInstant,
  asZoneId,
  findOverlap,
  firstInstantOf,
  formatSlot,
  resolveLocal,
  zonedAt,
  type OverlapSlot,
  type WorkHours,
} from '@world-clock/tz-core';
import { timeRangeOnAxis } from '@world-clock/tz-core/time';

type Lang = 'zh' | 'en';

/** 本地日 + 起止分钟 → 该工作段的绝对区间。与 overlap.ts 内部同构，偏移全问 Intl。 */
function workPiece(zone: string, date: string, work: WorkHours): { start: number; end: number } {
  const [y, m, d] = date.split('-').map(Number);
  const at = (minute: number): number => {
    const day = Math.floor(minute / 1440);
    const mod = ((minute % 1440) + 1440) % 1440;
    const shifted = new Date(Date.UTC(y!, m! - 1, d! + day));
    return firstInstantOf(
      resolveLocal(zone, {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth() + 1,
        day: shifted.getUTCDate(),
        hour: Math.floor(mod / 60),
        minute: mod % 60,
      }),
    ) as number;
  };
  return { start: at(work.startMinute), end: at(work.endMinute) };
}

const ymd = (zone: string, instant: number): string => {
  const t = zonedAt(zone, asInstant(instant)).local;
  return `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
};

export interface AxisBand {
  /** 在 0–100 轴上的起止百分比 */
  readonly startPct: number;
  readonly endPct: number;
  /** 带跨日标注的时段文本 */
  readonly label: string;
}

export interface MeetingRow {
  readonly zone: string;
  readonly name: string;
  readonly bands: readonly AxisBand[];
}

export interface MeetingSlot {
  readonly minutes: number;
  /** 可直接粘贴的整段文本 */
  readonly text: string;
  readonly startPct: number;
  readonly endPct: number;
  /** 起止绝对时刻（毫秒）——访客本地视图（meeting-share）要用它投影 */
  readonly start: number;
  readonly end: number;
}

export interface MeetingModel {
  readonly axisStart: number;
  readonly axisEnd: number;
  readonly rows: readonly MeetingRow[];
  readonly slots: readonly MeetingSlot[];
  readonly ics: string;
}

/**
 * 装配会议规划器的全部展示数据。
 *
 * @param names 与 zones 按位对齐的展示名（取自城市表），缺省用时区标识
 */
export function meetingModel(args: {
  readonly zones: readonly string[];
  readonly anchorZone: string;
  readonly date: string;
  readonly work: WorkHours;
  readonly lang: Lang;
  readonly names?: readonly string[];
}): MeetingModel {
  const { zones, date, work, lang } = args;
  const nameOf = (z: string, i: number): string => args.names?.[i] ?? z;

  // 轴：锚点城当日 00:00 → 次日 00:00（绝对时刻）。
  // hour 只接受 0–23，所以「次日 00:00」用 Date 进位后的年月日 + hour 0 表示。
  const yy = Number(date.slice(0, 4));
  const mm = Number(date.slice(5, 7));
  const dd = Number(date.slice(8, 10));
  const nextDay = new Date(Date.UTC(yy, mm - 1, dd + 1));
  const axisStart = firstInstantOf(
    resolveLocal(asZoneId(args.anchorZone), { year: yy, month: mm, day: dd, hour: 0, minute: 0 }),
  ) as number;
  const axisEnd = firstInstantOf(
    resolveLocal(asZoneId(args.anchorZone), {
      year: nextDay.getUTCFullYear(), month: nextDay.getUTCMonth() + 1, day: nextDay.getUTCDate(),
      hour: 0, minute: 0,
    }),
  ) as number;
  const span = axisEnd - axisStart;
  const pct = (t: number): number => Math.max(0, Math.min(100, ((t - axisStart) / span) * 100));
  const ref = { year: yy, month: mm, day: dd };

  const rows: MeetingRow[] = zones.map((zone, i) => {
    // 轴上覆盖的本地日历日：轴起点的本地日，可能还有终点那一天（跨日时区）
    const days = new Set([ymd(zone, axisStart), ymd(zone, axisEnd - 1)]);
    const bands: AxisBand[] = [];
    for (const day of days) {
      const piece = workPiece(zone, day, work);
      const s = Math.max(piece.start, axisStart);
      const e = Math.min(piece.end, axisEnd);
      if (e <= s) continue;
      const start = zonedAt(asZoneId(zone), asInstant(piece.start)).local;
      const end = zonedAt(asZoneId(zone), asInstant(piece.end)).local;
      bands.push({
        startPct: pct(s),
        endPct: pct(e),
        label: timeRangeOnAxis(start, end, ref, lang),
      });
    }
    bands.sort((a, b) => a.startPct - b.startPct);
    return { zone, name: nameOf(zone, i), bands };
  });

  const rawSlots: readonly OverlapSlot[] = zones.length >= 2
    ? findOverlap({ zones, date, anchorZone: args.anchorZone, work })
    : [];
  const slots: MeetingSlot[] = rawSlots.map((slot) => ({
    minutes: slot.minutes,
    text: formatSlot(slot, { locale: lang, style: 'paste' }),
    startPct: pct(slot.start),
    endPct: pct(slot.end),
    start: slot.start,
    end: slot.end,
  }));

  return {
    axisStart,
    axisEnd,
    rows,
    slots,
    ics: buildIcs(rawSlots, zones.map((z, i) => nameOf(z, i))),
  };
}

/** 把重叠窗口写成 .ics（UTC 时间，VEVENT），可被日历软件导入。 */
export function buildIcs(slots: readonly OverlapSlot[], names: readonly string[]): string {
  const stamp = (t: number): string => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s: string): string => s.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//World Clock//Meeting Planner//EN'];
  slots.forEach((slot, i) => {
    lines.push(
      'BEGIN:VEVENT',
      `UID:meeting-${slot.start}-${i}@world-clock`,
      `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(slot.start)}`,
      `DTEND:${stamp(slot.end)}`,
      `SUMMARY:${esc(names.join(' × '))} 重叠工作时段`,
      'END:VEVENT',
    );
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

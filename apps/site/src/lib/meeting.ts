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
  formatGap,
  formatSlot,
  nextTransition,
  resolveLocal,
  zonedAt,
  type OverlapSlot,
  type WorkHours,
  type WorkSpan,
} from '@world-clock/tz-core';
import { timeRangeOnAxis } from '@world-clock/tz-core/time';
import { dstTransitionFacts, type DstFacts } from './dst-note';
import { publicHoliday } from './holidays';

type Lang = 'zh' | 'en';

/** 本地日 + 起止分钟 → 工作段（绝对区间）。午休把工作段切成两截。 */
function workPieces(zone: string, date: string, work: WorkHours): { start: number; end: number }[] {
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
  const start = at(work.startMinute);
  const end = at(work.endMinute);
  if (end <= start) return [];
  const lunchStart = work.lunchStartMinute;
  const lunchEnd = work.lunchEndMinute;
  if (
    lunchStart === undefined ||
    lunchEnd === undefined ||
    lunchStart <= work.startMinute ||
    lunchEnd >= work.endMinute ||
    lunchEnd <= lunchStart
  ) {
    return [{ start, end }];
  }
  const ls = at(lunchStart);
  const le = at(lunchEnd);
  const out: { start: number; end: number }[] = [];
  if (ls > start) out.push({ start, end: ls });
  if (le < end) out.push({ start: le, end });
  return out;
}

/** 双方都醒着的退路时段（与 ClockApp 的 AWAKE 同一口径）。 */
const AWAKE: WorkHours = { startMinute: 7 * 60, endMinute: 23 * 60 };

/** 某地某天的工作时段（墙钟），只用于解释错开量，不参与重叠计算。 */
function spanOf(zone: string, date: string, work: WorkHours): WorkSpan {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return {
    zone,
    start: {
      year, month, day,
      hour: Math.floor(work.startMinute / 60),
      minute: work.startMinute % 60,
    },
    end: {
      year, month, day,
      hour: Math.floor(work.endMinute / 60),
      minute: work.endMinute % 60,
    },
  };
}

const ymd = (zone: string, instant: number): string => {
  const t = zonedAt(zone, asInstant(instant)).local;
  return `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
};

type Wall = { year: number; month: number; day: number; hour: number; minute: number };

const addDays = (date: string, days: number): string => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
};

const hm = (t: Wall): string => `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
const sameDate = (a: Wall, b: Wall): boolean => a.year === b.year && a.month === b.month && a.day === b.day;

/** 一条窗口在每位参与者当地的起止；`work` 只用来判断「是否在上班」。 */
function peopleOf(
  zones: readonly string[],
  names: readonly string[],
  slot: { readonly start: number; readonly end: number },
  work: WorkHours,
): SlotPerson[] {
  return zones.map((zone, i) => {
    const s: Wall = zonedAt(asZoneId(zone), asInstant(slot.start)).local;
    const e: Wall = zonedAt(asZoneId(zone), asInstant(slot.end)).local;
    const startMinute = s.hour * 60 + s.minute;
    const endMinute = e.hour * 60 + e.minute;
    const same = sameDate(s, e);
    const lunchStart = work.lunchStartMinute;
    const lunchEnd = work.lunchEndMinute;
    const lunchOverlap =
      same &&
      lunchStart !== undefined &&
      lunchEnd !== undefined &&
      lunchEnd > lunchStart &&
      startMinute < lunchEnd &&
      endMinute > lunchStart;
    const early = same && startMinute < work.startMinute ? work.startMinute - startMinute : 0;
    const late = same && endMinute > work.endMinute ? endMinute - work.endMinute : 0;
    const burden: Burden = !same
      ? 'late'
      : early > 0 && late > 0
        ? 'both'
        : early > 0
          ? 'early'
          : late > 0
            ? 'late'
            : lunchOverlap
              ? 'lunch'
              : 'none';
    return {
      zone,
      name: names[i] ?? zone,
      startHM: hm(s),
      endHM: hm(e),
      nextDay: !same,
      // 整段都落在工作时段内、且不跨午休才算「不迁就」；只擦到一角仍标琥珀色
      inWorkHours:
        same &&
        startMinute >= work.startMinute &&
        endMinute <= work.endMinute &&
        !lunchOverlap,
      burden,
      burdenMinutes: !same ? 12 * 60 : early + late + (lunchOverlap ? 60 : 0),
    };
  });
}

/** 排序：总迁就分钟更少 → 在上班的人更多 → 更长 → 更早。 */
function compareSlots(a: MeetingSlot, b: MeetingSlot): number {
  const burden = (s: MeetingSlot): number => s.people.reduce((sum, p) => sum + p.burdenMinutes, 0);
  const byBurden = burden(a) - burden(b);
  if (byBurden !== 0) return byBurden;
  const inWork = (s: MeetingSlot): number => s.people.filter((p) => p.inWorkHours).length;
  const byWork = inWork(b) - inWork(a);
  if (byWork !== 0) return byWork;
  const byMinutes = b.minutes - a.minutes;
  if (byMinutes !== 0) return byMinutes;
  return a.start - b.start;
}

/** 谁最吃亏 / 谁最轻松：按窗口内每人的迁就分钟数分组。 */
export interface Fairness {
  readonly hardest: readonly SlotPerson[];
  readonly easiest: readonly SlotPerson[];
  readonly hardestMinutes: number;
  readonly easiestMinutes: number;
}

function fairnessOf(slot: MeetingSlot | undefined): Fairness | null {
  if (!slot || slot.people.length === 0) return null;
  const sorted = [...slot.people].sort((a, b) => b.burdenMinutes - a.burdenMinutes);
  const hardestMinutes = sorted[0]!.burdenMinutes;
  const easiestMinutes = sorted[sorted.length - 1]!.burdenMinutes;
  return {
    hardest: sorted.filter((p) => p.burdenMinutes === hardestMinutes),
    easiest: sorted.filter((p) => p.burdenMinutes === easiestMinutes),
    hardestMinutes,
    easiestMinutes,
  };
}

/**
 * 默认推荐哪一段：先看「在上班的人」有几个，再看时长，最后取更早的一段。
 * 严格模式里所有人都工作时间，于是退化成「最长的一段」——口径简单、可解释。
 */
function bestSlotIndex(slots: readonly MeetingSlot[]): number {
  let best = -1;
  slots.forEach((slot, i) => {
    if (best < 0 || compareSlots(slot, slots[best]!) < 0) best = i;
  });
  return best;
}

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

/** 某个窗口在一位参与者当地的样子。 */
/** 某位参与者在窗口里要迁就的程度：不迁就 / 早起 / 晚睡 / 两头都占。 */
export type Burden = 'none' | 'early' | 'late' | 'both' | 'lunch';

export interface SlotPerson {
  readonly zone: string;
  readonly name: string;
  /** 当地起止（24 小时制，HH:MM） */
  readonly startHM: string;
  readonly endHM: string;
  /** 结束落在当地次日（跨午夜） */
  readonly nextDay: boolean;
  /** 整段都落在该地工作时段内（清醒兜底时用来标「要迁就」） */
  readonly inWorkHours: boolean;
  /** 相对该地工作时段要早起/晚睡的类型 */
  readonly burden: Burden;
  /** 在工作时段外多付出的分钟数（早起 + 晚睡） */
  readonly burdenMinutes: number;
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
  /** 逐城的当地起止，供「一眼看清谁几点开会」的紧凑卡片用 */
  readonly people: readonly SlotPerson[];
}

/** 未来 14 天内该城市的夏令时切换提醒。 */
export interface DstWarning {
  readonly zone: string;
  readonly name: string;
  readonly facts: DstFacts;
}

/** 所选日期当地可能是公众假期（只覆盖固定日期假期）。 */
export interface HolidayNotice {
  readonly zone: string;
  readonly name: string;
  readonly label: string;
}

/** 未来几天里值得优先考虑的一天。 */
export interface UpcomingDay {
  readonly date: string;
  readonly slot: MeetingSlot;
}

export interface MeetingModel {
  readonly axisStart: number;
  readonly axisEnd: number;
  readonly rows: readonly MeetingRow[];
  readonly slots: readonly MeetingSlot[];
  /**
   * 默认推荐哪一个窗口（`slots` 下标；无窗口为 -1）。
   * 排序口径：总迁就分钟少 → 在上班的人多 → 时长 → 更早。
   */
  readonly bestIndex: number;
  /**
   * 严格工作时间没有交集时的兜底：所有人 07:00–23:00 都醒着的窗口。
   * 有严格窗口时为空。
   */
  readonly awake: readonly MeetingSlot[];
  /** 无重叠且只有两座城市时，可直接粘贴的「为什么错开」文本；多城为空 */
  readonly gap: string;
  readonly ics: string;
  /** 最佳窗口里的「谁最吃亏 / 谁最轻松」；没有窗口为 null */
  readonly fairness: Fairness | null;
  /** 所选日期之后 14 天内的 DST 切换（每城最多一条） */
  readonly dstWarnings: readonly DstWarning[];
  /** 所选日期当地是固定日期公众假期的城市 */
  readonly holidays: readonly HolidayNotice[];
  /** 从所选日期起未来 7 天的最佳窗口（按迁就分钟、时长排序，最多 3 条） */
  readonly upcoming: readonly UpcomingDay[];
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
  const names = zones.map((z, i) => nameOf(z, i));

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
      for (const piece of workPieces(zone, day, work)) {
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
    }
    bands.sort((a, b) => a.startPct - b.startPct);
    return { zone, name: nameOf(zone, i), bands };
  });

  const rawSlots: readonly OverlapSlot[] = zones.length >= 2
    ? findOverlap({ zones, date, anchorZone: args.anchorZone, work })
    : [];
  const toSlot = (slot: OverlapSlot): MeetingSlot => ({
    minutes: slot.minutes,
    text: formatSlot(slot, {
      locale: lang,
      style: 'paste',
      ...(args.names ? { names } : {}),
    }),
    startPct: pct(slot.start),
    endPct: pct(slot.end),
    start: slot.start,
    end: slot.end,
    people: peopleOf(zones, names, slot, work),
  });
  const slots: MeetingSlot[] = rawSlots.map(toSlot);

  // 工作时间完全碰不上时，退一步找「都醒着」的窗口——三城以上同样适用。
  // 这里的 people.inWorkHours 按用户设的工作段判断，界面据此标出谁要迁就。
  const awake: MeetingSlot[] = slots.length === 0 && zones.length >= 2
    ? findOverlap({ zones, date, anchorZone: args.anchorZone, work: AWAKE })
        .map(toSlot)
        .sort(compareSlots)
    : [];

  const dstWarnings: DstWarning[] = [];
  const holidays: HolidayNotice[] = [];
  for (const [i, zone] of zones.entries()) {
    const name = names[i] ?? zone;
    const transition = nextTransition(zone, axisStart);
    if (transition && transition.at <= axisStart + 14 * 24 * 60 * 60 * 1000) {
      dstWarnings.push({
        zone,
        name,
        facts: dstTransitionFacts({ zone, transition, locale: lang }),
      });
    }
    const days = new Set([ymd(zone, axisStart), ymd(zone, axisEnd - 1)]);
    const holiday = [...days]
      .map((day) => publicHoliday(zone, day, lang))
      .find((h): h is NonNullable<typeof h> => h !== null);
    if (holiday) holidays.push({ zone, name, label: holiday.label });
  }

  const bestIndex = bestSlotIndex(slots);
  const bestSlot = slots[bestIndex] ?? awake[0];

  const upcoming: UpcomingDay[] = [];
  if (zones.length >= 2) {
    for (let offset = 1; offset <= 7; offset += 1) {
      const day = addDays(date, offset);
      const raw = findOverlap({ zones, date: day, anchorZone: args.anchorZone, work });
      if (raw.length === 0) continue;
      const daySlots = raw.map(toSlot).sort(compareSlots);
      upcoming.push({ date: day, slot: daySlots[0]! });
    }
  }
  upcoming.sort((a, b) => compareSlots(a.slot, b.slot) || a.date.localeCompare(b.date));

  return {
    axisStart,
    axisEnd,
    rows,
    slots,
    bestIndex,
    awake,
    gap: rawSlots.length === 0 && zones.length === 2
      ? formatGap({
          spans: zones.map((zone) => spanOf(zone, date, work)),
          awake: findOverlap({ zones, date, anchorZone: args.anchorZone, work: AWAKE }),
          options: { locale: lang, ...(args.names ? { names } : {}) },
        })
      : '',
    ics: buildIcs(rawSlots, names, lang),
    fairness: fairnessOf(bestSlot),
    dstWarnings,
    holidays,
    upcoming: upcoming.slice(0, 3),
  };
}

/** 把重叠窗口写成 .ics（UTC 时间，VEVENT），可被日历软件导入。 */
export function buildIcs(
  slots: readonly OverlapSlot[],
  names: readonly string[],
  lang: 'zh' | 'en' = 'zh',
): string {
  const stamp = (t: number): string => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s: string): string => s.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const summary = lang === 'zh' ? '重叠工作时段' : 'overlapping work hours';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//World Clock//Meeting Planner//EN'];
  slots.forEach((slot, i) => {
    lines.push(
      'BEGIN:VEVENT',
      `UID:meeting-${slot.start}-${i}@world-clock`,
      `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(slot.start)}`,
      `DTEND:${stamp(slot.end)}`,
      `SUMMARY:${esc(`${names.join(' × ')} ${summary}`)}`,
      'END:VEVENT',
    );
  });
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n');
}

/**
 * RFC 5545 折行：一行不超过 75 个八位组（UTF-8 字节），续行以单个空格开头。
 *
 * 中文一个字符 3 字节，两座城加标题很容易越过 75；严格实现会截断或拒绝，
 * 宽松实现虽然能读，但导出文件不该靠对方宽容。按字节切，切点避开 UTF-8
 * 续字节（0x80–0xBF），不会把一个汉字劈成两半。
 */
function foldIcsLine(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let start = 0;
  // 首行 75 字节；续行前面要加一个空格，所以正文只剩 74 字节
  let limit = 75;
  while (start < bytes.length) {
    let end = Math.min(start + limit, bytes.length);
    while (end > start && end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end -= 1;
    parts.push((start === 0 ? '' : ' ') + decoder.decode(bytes.subarray(start, end)));
    start = end;
    limit = 74;
  }
  return parts.join('\r\n');
}

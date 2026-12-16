/**
 * 会议规划器的「定下来」层 —— 把一整张时段表推进到一次可以发出的邀约。
 *
 * 这是总计划 M4（P1 会议协调）里**纯静态可行**的部分：
 *  - 共享链接：规划者用 `pick` 参数标记推荐时段，链接发出去即可复现全部状态；
 *  - 自动本地时区：接收者打开链接时，用 `Intl` 自动检测他所在的时区，
 *    直接显示「对你当地是几点、是否落在你的工作时段内」——不需要对方做任何设置；
 *  - 邀请文本：时段表 + 链接一次复制，贴进聊天软件就能用。
 *
 * 投票/多人协作需要存储后端，纯静态做不了，那一半不在本文件范围内。
 */
import { asInstant, asZoneId, firstInstantOf, resolveLocal, zonedAt, type WorkHours } from '@world-clock/tz-core';

/** 访客视角的一个时段 —— 全部是他自己时区的墙钟。 */
export interface VisitorView {
  /** 自动检测到的访客时区标识 */
  readonly zone: string;
  /** 时段起点在访客当地的墙钟「HH:mm」 */
  readonly startHM: string;
  /** 时段终点（不含）在访客当地的墙钟「HH:mm」 */
  readonly endHM: string;
  /** 起点所在访客本地日「YYYY-MM-DD」 */
  readonly startDate: string;
  /** 终点所在访客本地日「YYYY-MM-DD」（与起点日不同即跨日） */
  readonly endDate: string;
  /** 时段与访客工作时段是否有交集 */
  readonly withinWork: boolean;
  /** 整段都在访客工作时段内（比「有交集」更严） */
  readonly fullyWithin: boolean;
  /** ok=整段在上班时间；partial=有一部分落在工作时间外；early=比上班早；late=比下班晚 */
  readonly verdict: 'ok' | 'partial' | 'early' | 'late';
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
const ymdOf = (t: { year: number; month: number; day: number }): string =>
  `${t.year}-${pad2(t.month)}-${pad2(t.day)}`;
const hmOf = (t: { hour: number; minute: number }): string => `${pad2(t.hour)}:${pad2(t.minute)}`;

/** 某时区某本地日的工作段绝对区间（与 lib/meeting.ts 的 workPiece 同构）。 */
function workPiece(zone: string, date: string, work: WorkHours): { start: number; end: number } {
  const at = (minute: number): number => {
    const day = Math.floor(minute / 1440);
    const mod = ((minute % 1440) + 1440) % 1440;
    const shifted = new Date(Date.UTC(
      Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + day,
    ));
    return firstInstantOf(
      resolveLocal(asZoneId(zone), {
        year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate(),
        hour: Math.floor(mod / 60), minute: mod % 60,
      }),
    ) as number;
  };
  return { start: at(work.startMinute), end: at(work.endMinute) };
}

/**
 * 把一个绝对时段投影到访客的时区，并判断它是否落在访客的工作时段内。
 *
 * 相交判定覆盖跨日：访客工作段按「时段起点日」与「终点日」两天各算一次，
 * 任意一段与时段有交集即算在工作时间内（深夜跨日的时段也能判对）。
 */
export function visitorView(
  slot: { readonly start: number; readonly end: number },
  visitorZone: string,
  visitorWork: WorkHours,
): VisitorView {
  const startT = zonedAt(asZoneId(visitorZone), asInstant(slot.start)).local;
  // 终点直接取 slot.end 的墙钟：午夜收口自然显示「次日 00:00」，跨日一目了然。
  const endT = zonedAt(asZoneId(visitorZone), asInstant(slot.end)).local;
  const startDate = ymdOf(startT);
  const endDate = ymdOf(endT);

  let withinWork = false;
  let fullyWithin = false;
  const startMinute = startT.hour * 60 + startT.minute;
  const endMinute = endT.hour * 60 + endT.minute;
  for (const day of new Set([startDate, endDate])) {
    const piece = workPiece(visitorZone, day, visitorWork);
    if (Math.min(slot.end, piece.end) > Math.max(slot.start, piece.start)) withinWork = true;
  }
  if (startDate === endDate && endMinute > startMinute) {
    fullyWithin = startMinute >= visitorWork.startMinute && endMinute <= visitorWork.endMinute;
  }

  let verdict: VisitorView['verdict'];
  if (fullyWithin) verdict = 'ok';
  else if (withinWork) verdict = 'partial';
  else verdict = startMinute < visitorWork.startMinute ? 'early' : 'late';

  return {
    zone: visitorZone,
    startHM: hmOf(startT),
    endHM: hmOf(endT),
    startDate,
    endDate,
    withinWork,
    fullyWithin,
    verdict,
  };
}

/** 浏览器自动检测访客时区；拿不到时回退 UTC。仅在客户端调用。 */
export function detectVisitorZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** 组装「推荐时段」的 URL 查询串（规划者侧）；链接前缀由客户端用 location 拼。 */
export function shareQuery(params: {
  readonly zones: readonly string[];
  readonly date: string;
  readonly work: {
    readonly startHour: number;
    readonly endHour: number;
    readonly lunchStartHour?: number;
    readonly lunchEndHour?: number;
  };
  readonly pick: number;
}): string {
  const p = new URLSearchParams();
  p.set('zones', params.zones.join(','));
  p.set('date', params.date);
  p.set('work', `${params.work.startHour}-${params.work.endHour}`);
  if (params.work.lunchStartHour !== undefined && params.work.lunchEndHour !== undefined) {
    p.set('lunch', `${params.work.lunchStartHour}-${params.work.lunchEndHour}`);
  }
  p.set('pick', String(params.pick));
  return p.toString();
}

/** 从 URL 参数读推荐时段下标；非法或越界返回 null。 */
export function parsePick(raw: string | null, slotCount: number): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const i = Number(raw);
  return i >= 0 && i < slotCount ? i : null;
}

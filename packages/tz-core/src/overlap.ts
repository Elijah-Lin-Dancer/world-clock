/**
 * 重叠工作时段 —— **精确区间求交，不做扫描**（ADR 0003 决策 7）。
 *
 * 为什么单独成文件：这个模块只依赖 `clock.ts` 与 `internal.ts`，
 * **完全不依赖城市表**。于是轻量入口 `./time` 也能导出它 ——
 * 场景指南页要在客户端算出「北京 17:00–18:00 对应伦敦 09:00–10:00」，
 * 如果这条路径必须经过 `cities.ts`（309 城、gzip 17.3 KB），
 * 内容页就会平白多背 17 KB（#035 刚把这部分体积消掉，不能反弹）。
 *
 * 一条纪律：**给人看的时间文本只在 tz-core 生成**（ADR 0003 决策 5 规则 4）。
 * 页面不许自己拼时间字符串，否则「首页写 17:00、指南写 16:00」这类漂移
 * 在架构上就会变得可能。
 */
import { firstInstantOf, resolveLocal, zonedAt } from './clock';
import { assertZone, MS_PER_MINUTE } from './internal';
import type {
  Instant,
  LocalDateTime,
  OverlapLocal,
  OverlapQuery,
  OverlapSlot,
  WorkHours,
  ZoneId,
} from './types';

/** 把「当天第 N 分钟」还原成日历字段；N 到 1440 会自然进位到次日 00:00。 */
function localFromMinuteOfDay(
  year: number,
  month: number,
  day: number,
  minuteOfDay: number,
): LocalDateTime {
  const midnightUTC = Date.UTC(year, month - 1, day);
  const shifted = new Date(midnightUTC + minuteOfDay * MS_PER_MINUTE);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

function assertMinuteOfDay(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 1440) {
    throw new RangeError(`${label} must be an integer within 0..1440, got ${value}`);
  }
}

/** 'YYYY-MM-DD'，用于把墙钟日期当键。 */
function ymdOf(local: LocalDateTime): string {
  return `${local.year}-${String(local.month).padStart(2, '0')}-${String(local.day).padStart(2, '0')}`;
}

/** 某城市某个**本地**日历日的工作区间（绝对时刻，半开）。 */
function workIntervalsOf(
  zone: string,
  date: string,
  work: WorkHours,
): { start: number; end: number }[] {
  const [year, month, day] = date.split('-').map(Number);
  const at = (minuteOfDay: number): number =>
    firstInstantOf(resolveLocal(zone, localFromMinuteOfDay(year!, month!, day!, minuteOfDay))) as number;
  const start = at(work.startMinute);
  const end = at(work.endMinute);
  if (end <= start) return [];

  const lunchStart = work.lunchStartMinute;
  const lunchEnd = work.lunchEndMinute;
  if (
    lunchStart === undefined ||
    lunchEnd === undefined ||
    !Number.isInteger(lunchStart) ||
    !Number.isInteger(lunchEnd) ||
    lunchStart <= work.startMinute ||
    lunchEnd >= work.endMinute ||
    lunchEnd <= lunchStart
  ) {
    return [{ start, end }];
  }

  const lunchStartAbs = at(lunchStart);
  const lunchEndAbs = at(lunchEnd);
  const out: { start: number; end: number }[] = [];
  if (lunchStartAbs > start) out.push({ start, end: lunchStartAbs });
  if (lunchEndAbs < end) out.push({ start: lunchEndAbs, end });
  return out;
}

/**
 * 某城市落在给定绝对窗口内的所有工作段。
 *
 * 这里是整个函数唯一绕的地方，值得说清：对方的「同一天」可能落在锚点日历日的
 * **前一天**——北京上午 9 点正是檀香山前一天下午 3 点。所以不能硬套同一个 date，
 * 而要按绝对窗口反推对方覆盖了哪几个本地日历日（窗口 ≤ 24h，最多两天）。
 */
function piecesWithin(
  zone: string,
  window: { start: number; end: number },
  work: WorkHours,
): { start: number; end: number }[] {
  const from = zonedAt(zone, window.start as Instant).local;
  const to = zonedAt(zone, (window.end - 1) as Instant).local;
  const days = new Set([ymdOf(from), ymdOf(to)]);

  const out: { start: number; end: number }[] = [];
  for (const day of days) {
    for (const piece of workIntervalsOf(zone, day, work)) {
      if (piece.end > window.start && piece.start < window.end) out.push(piece);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * 找出所有时区工作时段的重叠区间（ADR 0003 决策 7：精确区间求交，不扫描）。
 *
 * 语义：以 `anchorZone` 在 `date` 这一天的工作窗口为基准，求各城**同时也在上班**
 * 的绝对区间。锚点日决定「讨论哪一天」，但对方城市的墙钟日期可以落在锚点的前一天
 * ——北京 9:00–12:00 对应檀香山前一天 15:00–18:00，这是真实可用的会议窗口。
 *
 * 早期实现要求所有城市共用同一个日历日，结果把北京 × 檀香山判成「永不重叠」：
 * 差 18 小时的两个地方不存在共同的日历日。ADR 0003 决策 7 的修订记录了这次纠正。
 */
export function findOverlap(query: OverlapQuery): readonly OverlapSlot[] {
  const { zones, date, work } = query;
  const granularity = query.granularityMinutes ?? 15;

  if (zones.length < 2) {
    throw new RangeError('findOverlap requires at least 2 zones');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new RangeError(`invalid date, expected YYYY-MM-DD: ${date}`);
  }
  assertMinuteOfDay(work.startMinute, 'work.startMinute');
  assertMinuteOfDay(work.endMinute, 'work.endMinute');
  if (work.endMinute <= work.startMinute) {
    throw new RangeError('work.endMinute must be greater than work.startMinute (same-day window)');
  }
  if ((work.lunchStartMinute === undefined) !== (work.lunchEndMinute === undefined)) {
    throw new RangeError('lunchStartMinute and lunchEndMinute must be provided together');
  }
  if (work.lunchStartMinute !== undefined && work.lunchEndMinute !== undefined) {
    assertMinuteOfDay(work.lunchStartMinute, 'work.lunchStartMinute');
    assertMinuteOfDay(work.lunchEndMinute, 'work.lunchEndMinute');
    if (
      work.lunchStartMinute <= work.startMinute ||
      work.lunchEndMinute >= work.endMinute ||
      work.lunchEndMinute <= work.lunchStartMinute
    ) {
      throw new RangeError('lunch break must sit inside the work window');
    }
  }

  for (const zone of zones) assertZone(zone);

  // 锚点必须是 zones 里的一座；不在就退化为第一座（调用方约定了顺序，但不该因此崩）
  const anchorZone = zones.includes(query.anchorZone) ? query.anchorZone : zones[0]!;
  const anchorPieces = workIntervalsOf(anchorZone, date, work);
  if (anchorPieces.length === 0) return [];
  const anchorSpan = {
    start: anchorPieces[0]!.start,
    end: anchorPieces[anchorPieces.length - 1]!.end,
  };

  // 逐城收窄：每加一座城，就把候选区间集合与它的工作段求交
  let windows: { start: number; end: number }[] = anchorPieces;
  for (const zone of zones) {
    if (zone === anchorZone) continue;
    const next: { start: number; end: number }[] = [];
    for (const window of windows) {
      for (const piece of piecesWithin(zone, anchorSpan, work)) {
        const start = Math.max(window.start, piece.start);
        const end = Math.min(window.end, piece.end);
        if (end > start) next.push({ start, end });
      }
    }
    if (next.length === 0) return [];
    windows = next;
  }

  windows.sort((a, b) => a.start - b.start);

  return windows.map((window): OverlapSlot => {
    // 对齐到整刻只为好读，不是计算手段。若对齐后连一刻都不剩，保留原区间——
    // 「只重叠 8 分钟」这个信息比漂亮的整点更有用。
    const step = granularity * MS_PER_MINUTE;
    let alignedStart = Math.ceil(window.start / step) * step;
    let alignedEnd = Math.floor(window.end / step) * step;

    if (alignedEnd <= alignedStart) {
      alignedStart = window.start;
      alignedEnd = window.end;
    }

    const locals = zones.map((zone): OverlapLocal => {
      const at = zonedAt(zone, alignedStart as Instant);
      const minuteOfDay = at.local.hour * 60 + at.local.minute;
      const inWorkHours = minuteOfDay >= work.startMinute && minuteOfDay < work.endMinute;
      const back = resolveLocal(zone, at.local);

      return {
        zone: zone as ZoneId,
        local: at.local,
        inWorkHours,
        dstAmbiguous: back.kind === 'ambiguous',
      };
    });

    return {
      start: alignedStart as Instant,
      end: alignedEnd as Instant,
      minutes: (alignedEnd - alignedStart) / MS_PER_MINUTE,
      locals,
    };
  });
}

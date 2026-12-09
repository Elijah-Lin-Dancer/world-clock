/**
 * `tz-core` 的公开接口（ADR 0003 决策 5，**已冻结**）。
 *
 * 页面、组件、地球**只能**从这里 import —— 不许直接摸 `luxon` / `@vvo/tzdb`（ADR 0003 规则 1）。
 * 这样「页面显示 10:00、地球显示 11:00」这类 bug 在架构上不可能发生。
 */
import { cityByZone } from './cities';
import { asInstant, asZoneId, resolveLocal, zonedAt } from './clock';
import { assertZone, MS_PER_MINUTE } from './internal';
import type {
  FormatOptions,
  Instant,
  LocalDateTime,
  LocalResolution,
  OverlapLocal,
  OverlapQuery,
  OverlapSlot,
  WorkHours,
  ZoneId,
} from './types';

export * from './types';
export { asInstant, asZoneId, nowInstant, resolveLocal, zonedAt } from './clock';
export { CITY_TZDB_VERSION, FEATURED_ZONE_ORDER } from './generated/cities';
export { listCities, searchCities, cityByZone } from './cities';
export { citySlug, citySlugOf, zoneBySlug, allCitySlugs, type CitySlugEntry } from './slug';
export { subsolarPoint, subsolarVector, type SubsolarPoint } from './solar';
export {
  sunAltitude,
  sunTimes,
  solarNoon,
  daylightPhase,
  SUNRISE_ALTITUDE_DEG,
  type SunTimes,
  type SunDayKind,
  type DaylightPhase,
} from './sun';
export { nextTransition, type ZoneTransition } from './transitions';

/**
 * tzdata 版本，写进验收记录使「环境不同」可追溯（ADR 0003 决策 3）。
 *
 * Node 暴露 `process.versions.tz`（如 `2025b`）；浏览器不暴露，回退为 `runtime`。
 * 因此「用例在 CI 与真机不一致」时，先比对这一行是不是同一个值。
 */
export const TZDATA_VERSION: string = (() => {
  const proc = (globalThis as { process?: { versions?: Record<string, string | undefined> } })
    .process;
  const v = proc?.versions?.tz;
  return typeof v === 'string' && v.length > 0 ? v : 'runtime';
})();

/* ── 重叠工作时段 ─────────────────────────────────────── */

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

/**
 * 取区间的代表时刻。
 *
 * 二义时取**较早**的那一个：工作时段起点落在回拨区间说明这一天刚开始上班，
 * 取晚会把整个区间整体后移一小时。该选择会被 `dstAmbiguous` 标出来，供上层提示用户。
 */
function firstInstantOf(resolution: LocalResolution): Instant {
  return resolution.kind === 'ambiguous' ? resolution.instants[0] : resolution.instant;
}

/** 'YYYY-MM-DD'，用于把墙钟日期当键。 */
function ymdOf(local: LocalDateTime): string {
  return `${local.year}-${pad2(local.month)}-${pad2(local.day)}`;
}

/** 某城市某个**本地**日历日的工作区间（绝对时刻，半开）。 */
function workIntervalOf(
  zone: string,
  date: string,
  work: WorkHours,
): { start: number; end: number } {
  const [year, month, day] = date.split('-').map(Number);
  const start = firstInstantOf(
    resolveLocal(zone, localFromMinuteOfDay(year!, month!, day!, work.startMinute)),
  );
  const end = firstInstantOf(
    resolveLocal(zone, localFromMinuteOfDay(year!, month!, day!, work.endMinute)),
  );
  return { start, end };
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
  const from = zonedAt(zone, asInstant(window.start)).local;
  const to = zonedAt(zone, asInstant(window.end - 1)).local;
  const days = new Set([ymdOf(from), ymdOf(to)]);

  const out: { start: number; end: number }[] = [];
  for (const day of days) {
    const piece = workIntervalOf(zone, day, work);
    if (piece.end > window.start && piece.start < window.end) out.push(piece);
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

  for (const zone of zones) assertZone(zone);

  // 锚点必须是 zones 里的一座；不在就退化为第一座（调用方约定了顺序，但不该因此崩）
  const anchorZone = zones.includes(query.anchorZone) ? query.anchorZone : zones[0]!;
  const anchorPiece = workIntervalOf(anchorZone, date, work);
  if (anchorPiece.end <= anchorPiece.start) return [];

  // 逐城收窄：每加一座城，就把候选区间集合与它的工作段求交
  let windows: { start: number; end: number }[] = [anchorPiece];
  for (const zone of zones) {
    if (zone === anchorZone) continue;
    const next: { start: number; end: number }[] = [];
    for (const window of windows) {
      for (const piece of piecesWithin(zone, anchorPiece, work)) {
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
      const at = zonedAt(zone, asInstant(alignedStart));
      const minuteOfDay = at.local.hour * 60 + at.local.minute;
      const inWorkHours = minuteOfDay >= work.startMinute && minuteOfDay < work.endMinute;
      const back = resolveLocal(zone, at.local);

      return {
        zone: asZoneId(zone),
        local: at.local,
        inWorkHours,
        dstAmbiguous: back.kind === 'ambiguous',
      };
    });

    return {
      start: asInstant(alignedStart),
      end: asInstant(alignedEnd),
      minutes: (alignedEnd - alignedStart) / MS_PER_MINUTE,
      locals,
    };
  });
}

/* ── 人类可读文本 ─────────────────────────────────────── */

/** U+2013，与 ADR 冻结示例里的破折号一致；不要写成连字符 `-`。 */
const EN_DASH = '–';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function hhmm(local: LocalDateTime): string {
  return `${pad2(local.hour)}:${pad2(local.minute)}`;
}

function dateText(local: LocalDateTime): string {
  return `${local.year}-${pad2(local.month)}-${pad2(local.day)}`;
}

/** 墙钟日期差（天）。用 UTC 解析纯日期，不引入任何时区。 */
function dayDiff(local: LocalDateTime, ref: LocalDateTime): number {
  const a = Date.UTC(local.year, local.month - 1, local.day);
  const b = Date.UTC(ref.year, ref.month - 1, ref.day);
  return Math.round((a - b) / 86_400_000);
}

/**
 * 把一段区间标到参照日的时间轴上。
 *
 * 为什么必须标：北京 9:00–12:00 对应檀香山**前一天** 15:00–18:00，
 * 只写「15:00–18:00」会被读成同一天下午——约会议时差一天就是灾难。
 *
 * 中文按语序加前缀（「次日 03:00–12:00」「20:00–次日 05:00」），
 * 英文整体加后缀（`03:00–12:00 (+1d)`），两边的读法各自自然。
 */
function timeRangeOnAxis(
  start: LocalDateTime,
  end: LocalDateTime,
  ref: LocalDateTime,
  locale: 'zh' | 'en',
): string {
  const ds = dayDiff(start, ref);
  const de = dayDiff(end, ref);

  if (locale === 'zh') {
    const mark = (d: number): string => (d === 0 ? '' : d > 0 ? '次日 ' : '前一天 ');
    const head = mark(ds);
    const mid = de === ds || de === 0 ? '' : mark(de);
    return `${head}${hhmm(start)}${EN_DASH}${mid}${hhmm(end)}`;
  }

  // 英文：取「非零的那个端点」当整段的后缀。ds=-1/de=0 时后缀是 (-1d)，
  // 语义等价于「前一天 20:00 到当天 05:00」。
  const tail = de !== 0 ? de : ds;
  const suffix = tail === 0 ? '' : tail > 0 ? ' (+1d)' : ' (-1d)';
  return `${hhmm(start)}${EN_DASH}${hhmm(end)}${suffix}`;
}

/**
 * 星期几。
 *
 * 用 `timeZone: 'UTC'` 把墙上日期当成 UTC 日期来取星期，
 * 避免「用本地时区解析墙上日期」再引入一次偏移错误。
 */
function weekdayText(local: LocalDateTime, locale: 'zh' | 'en'): string {
  const asUTC = new Date(Date.UTC(local.year, local.month - 1, local.day));
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(asUTC);
}

function durationText(minutes: number, locale: 'zh' | 'en'): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (locale === 'zh') {
    if (hours === 0) return `${rest} 分钟`;
    if (rest === 0) return `${hours} 小时`;
    return `${hours} 小时 ${rest} 分钟`;
  }
  if (hours === 0) return `${rest}m`;
  if (rest === 0) return `${hours}h`;
  return `${hours}h ${rest}m`;
}

function offsetText(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  return rest === 0 ? `UTC${sign}${hours}` : `UTC${sign}${hours}:${pad2(rest)}`;
}

/**
 * 取展示名。
 *
 * 名字统一来自 `cities.ts`（与搜索、地球同一份数据），**不再维护第二份城市名字典** ——
 * 两份字典必然漂移，`formatSlot` 输出「北京」而搜索显示「Beijing」这种不一致会被用户当成 bug。
 */
function nameOf(zone: string, locale: 'zh' | 'en', kind: 'city' | 'country' | 'iana'): string {
  if (kind === 'iana') return zone;
  const meta = cityByZone(zone, { locale });
  if (!meta) return zone.split('/').pop()?.replace(/_/g, ' ') ?? zone;
  return kind === 'country' ? meta.country : meta.city;
}

/**
 * 把重叠区间渲染成可直接粘贴的文本（ADR 0003 决策 6，**格式已冻结**）。
 *
 * 三条不可动的规则：
 * 1. 必须含完整日期 + 星期 + 每地起止时间 + 城市名 + 重叠时长
 * 2. **禁止输出裸时间**——那是 M1 的反例，接口层直接堵死
 * 3. 日期取 `slot.locals[0]` 所在时区的当地日期，调用方应把 anchorZone 放在第一位
 *
 * 各时区的结束时刻由 `zonedAt(zone, slot.end)` 重新计算，而不是「开始 + 时长」：
 * 跨越夏令时跳变时后者会差一小时。
 */
export function formatSlot(slot: OverlapSlot, options: FormatOptions): string {
  const anchor = slot.locals[0];
  if (!anchor) {
    throw new RangeError('slot has no locals');
  }

  const { locale, style } = options;
  const zoneLabel = options.timeZoneLabel ?? 'city';

  if (style === 'short') {
    return hhmm(anchor.local);
  }

  // 中文用全角括号，末尾不留空格；英文括号后需要空格再接时间。
  const head =
    locale === 'zh'
      ? `${dateText(anchor.local)}（${weekdayText(anchor.local, locale)}）`
      : `${dateText(anchor.local)} (${weekdayText(anchor.local, locale)}) `;

  const segments = slot.locals.map((item) => {
    const endLocal = zonedAt(item.zone, slot.end).local;
    const name = nameOf(item.zone, locale, zoneLabel);
    return `${timeRangeOnAxis(item.local, endLocal, anchor.local, locale)} ${name}`;
  });

  if (style === 'full') {
    const detailed = slot.locals.map((item, index) => {
      const at = zonedAt(item.zone, slot.start);
      const offset = offsetText(at.utcOffsetMinutes);
      const dst = at.isDST ? (locale === 'zh' ? '，夏令时' : ', DST') : '';
      return locale === 'zh'
        ? `${segments[index]}（${offset}${dst}）`
        : `${segments[index]} (${offset}${dst})`;
    });
    // 中文段落以全角「）」结尾，再接「 / 」会多出半个空格，所以只用「/ 」
    const separator = locale === 'zh' ? '/ ' : ' / ';
    const tail =
      locale === 'zh'
        ? `（重叠 ${durationText(slot.minutes, locale)}）`
        : ` (${durationText(slot.minutes, locale)} overlap)`;
    return `${head}${detailed.join(separator)}${tail}`;
  }

  const tail =
    locale === 'zh'
      ? `（重叠 ${durationText(slot.minutes, locale)}）`
      : ` (${durationText(slot.minutes, locale)} overlap)`;

  return `${head}${segments.join(' / ')}${tail}`;
}

/** 某地某天的工作时段（墙钟）。用于解释「为什么这两座城市碰不上」。 */
export interface WorkSpan {
  readonly zone: ZoneId | string;
  readonly start: LocalDateTime;
  readonly end: LocalDateTime;
}

export interface GapFormatOptions {
  readonly locale: 'zh' | 'en';
  readonly timeZoneLabel?: 'city' | 'country' | 'iana';
}

/**
 * 工作时段完全不重叠时的可复制文本。
 *
 * 为什么不能只说「没有重叠」：用户来这里是要**把会定下来**的，一句否定等于把他退回原点。
 * 所以这段文本必须自带三样东西，缺一样他就得自己算：
 *   1. 为什么没有（两地各自的上班时段，让他一眼看出错开多少）
 *   2. 退一步的可行窗口（双方都醒着的时间——这往往真的能开会）
 *   3. 能直接贴进聊天框的完整上下文（日期、星期、城市名；裸时间一律不出现）
 *
 * `awake` 传空数组时不会编一个假时段，只说明这几天没有共同清醒窗口。
 * （数学上任意两个时区差 ≤26h，而 7:00–23:00 两边各有 16h，交集必然非空；
 *  真出现 null 说明调用方给的不是两个时区，宁可如实说也不假装。）
 */
export function formatGap(args: {
  readonly spans: readonly WorkSpan[];
  readonly awake: readonly OverlapSlot[];
  readonly options: GapFormatOptions;
}): string {
  const first = args.spans[0];
  if (!first) throw new RangeError('formatGap requires at least 1 span');

  const { locale } = args.options;
  const zoneLabel = args.options.timeZoneLabel ?? 'city';
  const anchorZone = first.zone;
  const anchorName = nameOf(anchorZone, locale, zoneLabel);

  const head =
    locale === 'zh'
      ? `${dateText(first.start)}（${weekdayText(first.start, locale)}）工作时段不重叠`
      : `${dateText(first.start)} (${weekdayText(first.start, locale)}) no overlapping work hours`;

  /**
   * 全部换到锚点城市的时间轴上。
   *
   * 这一段是整个函数存在的理由：如果照抄各城的本地墙钟，
   * 北京与圣保罗都会写成「09:00–18:00」，看起来毫无差别；
   * 换成「按北京的时间」，圣保罗就是 20:00–次日 03:00——错开多少一眼可见。
   */
  const onAnchorAxis = args.spans.map((span) => {
    const start = firstInstantOf(resolveLocal(span.zone, span.start));
    const end = firstInstantOf(resolveLocal(span.zone, span.end));
    return {
      zone: span.zone,
      start: zonedAt(anchorZone, start).local,
      end: zonedAt(anchorZone, end).local,
    };
  });

  const workLine = onAnchorAxis
    .map(
      (span) =>
        `${timeRangeOnAxis(span.start, span.end, first.start, locale)} ${nameOf(span.zone, locale, zoneLabel)}`,
    )
    .join(' / ');

  const lines = [
    head,
    locale === 'zh' ? `按${anchorName}的时间：${workLine}` : `In ${anchorName} time: ${workLine}`,
  ];

  /**
   * 跨 18 小时的两个地方，清醒窗口常常有**两段**——北京早上对应对方傍晚，
   * 北京晚上对应对方早上。只报一段等于替用户做了选择，而他可能只方便其中一个。
   */
  const awakeLine = (slot: OverlapSlot): string => {
    const parts = slot.locals
      .map((item) => {
        const endLocal = zonedAt(item.zone, slot.end).local;
        const name = nameOf(item.zone, locale, zoneLabel);
        return `${timeRangeOnAxis(item.local, endLocal, first.start, locale)} ${name}`;
      })
      .join(locale === 'zh' ? '，' : ', ');
    const tail =
      locale === 'zh'
        ? `（${durationText(slot.minutes, locale)}）`
        : ` (${durationText(slot.minutes, locale)})`;
    return `${parts}${tail}`;
  };

  const awake = args.awake;
  if (awake.length === 1) {
    lines.push(
      locale === 'zh' ? `两边都醒着：${awakeLine(awake[0]!)}` : `Both awake: ${awakeLine(awake[0]!)}`,
    );
  } else if (awake.length > 1) {
    lines.push(locale === 'zh' ? '两边都醒着（任选其一）：' : 'Both awake (pick one):');
    for (const slot of awake) lines.push(`  ${awakeLine(slot)}`);
  } else {
    lines.push(
      locale === 'zh' ? '三天内没有双方都醒着的时段' : 'No window when both sides are awake in three days',
    );
  }

  return lines.join('\n');
}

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

/**
 * 找出所有时区工作时段的重叠区间（ADR 0003 决策 7：精确区间求交，不扫描）。
 *
 * 每个时区的「当天」都以 `query.date` 这个日历日为准——即各国按同一个日历日上班，
 * 而不是按各自的当地日期。轴对齐后交集才有意义，否则北京 9 点与纽约 9 点会被算成同一刻。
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

  const [year, month, day] = date.split('-').map(Number);

  const intervals = zones.map((zone) => {
    assertZone(zone);
    const startRes = resolveLocal(zone, localFromMinuteOfDay(year, month, day, work.startMinute));
    const endRes = resolveLocal(zone, localFromMinuteOfDay(year, month, day, work.endMinute));
    return {
      zone: asZoneId(zone),
      start: firstInstantOf(startRes),
      end: firstInstantOf(endRes),
    };
  });

  const start = Math.max(...intervals.map((i) => i.start));
  const end = Math.min(...intervals.map((i) => i.end));

  if (end <= start) {
    return [];
  }

  // 对齐到整刻只为好读，不是计算手段。若对齐后连一刻都不剩，保留原区间——
  // 「只重叠 8 分钟」这个信息比漂亮的整点更有用。
  const step = granularity * MS_PER_MINUTE;
  let alignedStart = Math.ceil(start / step) * step;
  let alignedEnd = Math.floor(end / step) * step;

  if (alignedEnd <= alignedStart) {
    alignedStart = start;
    alignedEnd = end;
  }

  const locals = intervals.map((i): OverlapLocal => {
    const at = zonedAt(i.zone, asInstant(alignedStart));
    const minuteOfDay = at.local.hour * 60 + at.local.minute;
    const inWorkHours =
      minuteOfDay >= work.startMinute && minuteOfDay < work.endMinute;
    const back = resolveLocal(i.zone, at.local);

    return {
      zone: i.zone,
      local: at.local,
      inWorkHours,
      dstAmbiguous: back.kind === 'ambiguous',
    };
  });

  return [
    {
      start: asInstant(alignedStart),
      end: asInstant(alignedEnd),
      minutes: (alignedEnd - alignedStart) / MS_PER_MINUTE,
      locals,
    },
  ];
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
    const range = `${hhmm(item.local)}${EN_DASH}${hhmm(endLocal)}`;
    return `${range} ${name}`;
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

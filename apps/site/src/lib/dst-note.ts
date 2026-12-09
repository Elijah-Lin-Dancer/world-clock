/**
 * 夏令时切换的提示文案。
 *
 * 抽出来的理由很直接：这段逻辑原本埋在 1000 行的 Astro 组件里，
 * 于是「回拨那天到底该说 01:00–02:00 还是 02:00–03:00」这种问题
 * 只能靠肉眼看页面来验证——而它恰恰是全站最容易算错的一处。
 *
 * 这里只产出**事实**（城市、日期、小时数、时间区间），句子由 i18n 字典拼。
 * 这样英文页的中文残留审计依然能覆盖到这段文案。
 */
import { cityByZone, type ZoneTransition } from '@world-clock/tz-core';

export type Lang = 'zh' | 'en';

export interface DstFacts {
  /** 城市名（当前语言） */
  readonly city: string;
  /** 切换发生的日期，如「11月5日」/「Nov 5」 */
  readonly date: string;
  /** 偏移变化的小时数，如「1」/「0.5」 */
  readonly hours: string;
  /** 受影响的墙钟区间，如「01:00–02:00」 */
  readonly range: string;
  /** 区间起点的墙钟时刻（HH:MM） */
  readonly from: string;
  /** 区间终点的墙钟时刻（HH:MM） */
  readonly to: string;
  /** 区间是否跨过午夜 */
  readonly crossesMidnight: boolean;
  /** true = 回拨（那一小时走两次）；false = 前跳（那一小时不存在） */
  readonly backwards: boolean;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function hm(hour: number, minute: number): string {
  return `${pad2(hour)}:${pad2(minute)}`;
}

function shortDate(year: number, month: number, day: number): string {
  return `${pad2(month)}-${pad2(day)}`;
}

const MONTHS_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** 切换点两侧的墙钟。切换瞬间的偏移已经变了，所以要用各自的偏移去还原。 */
function wallClockAt(instant: number, offsetMinutes: number) {
  const d = new Date(instant + offsetMinutes * 60_000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

function dateText(
  year: number,
  month: number,
  day: number,
  locale: Lang,
): string {
  if (locale === 'zh') return `${month}月${day}日`;
  return `${MONTHS_EN[month - 1]} ${day}`;
}

/**
 * 描述一次切换对用户的影响。
 *
 * 回拨（秋令时结束）：切换前后的墙钟差是 1 小时，那 1 小时**会走两次**，
 * 区间写「01:00–02:00」（即回拨后 01:00 又回到 01:00）。
 * 前跳（春令时开始）：那一小时**不存在**，区间写「02:00–03:00」。
 *
 * 两种情况共用一套算法：把切换时刻分别按旧偏移与新偏移还原成墙钟，
 * 就得到区间两端。旧偏移那一端是「消失/重复」的那一侧。
 */
export function dstTransitionFacts(args: {
  readonly zone: string;
  readonly transition: ZoneTransition;
  readonly locale: Lang;
  readonly timeZoneLabel?: 'city' | 'country' | 'iana';
}): DstFacts {
  const { zone, transition, locale } = args;
  const label = args.timeZoneLabel ?? 'city';

  const before = wallClockAt(transition.at, transition.offsetBefore);
  const after = wallClockAt(transition.at, transition.offsetAfter);
  const backwards = transition.offsetAfter < transition.offsetBefore;

  // 回拨：重复的是 [after, before)；前跳：缺掉的是 [before, after)
  const from = backwards ? after : before;
  const to = backwards ? before : after;

  const sameDay =
    from.year === to.year && from.month === to.month && from.day === to.day;
  const range = sameDay
    ? `${hm(from.hour, from.minute)}–${hm(to.hour, to.minute)}`
    : `${shortDate(from.year, from.month, from.day)} ${hm(from.hour, from.minute)}–${shortDate(
        to.year,
        to.month,
        to.day,
      )} ${hm(to.hour, to.minute)}`;

  const absHours = Math.abs(transition.offsetAfter - transition.offsetBefore) / 60;

  const meta = cityByZone(zone, { locale });
  const city =
    label === 'iana'
      ? zone
      : label === 'country'
        ? (meta?.country ?? zone)
        : (meta?.city ?? zone.split('/').pop()?.replace(/_/g, ' ') ?? zone);

  return {
    city,
    from: hm(from.hour, from.minute),
    to: hm(to.hour, to.minute),
    crossesMidnight: !sameDay,
    // 日期取**区间起点**那天：圣地亚哥回拨那次重复的是 4 月 4 日 23:00 到 4 月 5 日 00:00，
    // 标成「4 月 5 日」会让人以为受影响的是 5 号整天
    date: dateText(from.year, from.month, from.day, locale),
    hours: Number.isInteger(absHours) ? String(absHours) : absHours.toFixed(1),
    range,
    backwards,
  };
}

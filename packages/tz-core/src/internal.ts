/**
 * `tz-core` 内部工具：只做「Intl ↔ 数字」的转换，不对外导出。
 *
 * 分层（ADR 0003 决策 3）：
 * - 城市 / 国家 / 坐标 / 别名 → tzdb（元数据，尚未接入）
 * - 偏移 / 夏令时规则 / 缩写 → 运行时 `Intl` 的 IANA 数据
 *
 * 两条硬规矩：
 * 1. **不手写任何 UTC 偏移常量**（硬约束 3）。想加 `+8` 这种数字，先回读 ADR。
 * 2. 这里不返回 `Date`，只用 epoch 毫秒数值——`Date` 在模块间传播就会混用本地/绝对语义。
 */

import type { LocalDateTime } from './types';

/** Intl formatter 构造成本高，按时区缓存。key 是 IANA 名。 */
const partsFormatters = new Map<string, Intl.DateTimeFormat>();
const abbrevFormatters = new Map<string, Intl.DateTimeFormat>();

const MINUTE_MS = 60_000;
export const MS_PER_MINUTE = MINUTE_MS;

function partsFormatter(zone: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      // h23 而不是 hour12:false —— 后者在部分 ICU 版本会把午夜返回成 24
      hourCycle: 'h23',
    });
    partsFormatters.set(zone, f);
  }
  return f;
}

/** 非法时区名在这里就抛 RangeError，不要让它流到调用方手里变成 NaN。 */
export function assertZone(zone: string): void {
  try {
    partsFormatter(zone);
  } catch {
    throw new RangeError(`unknown IANA time zone: ${zone}`);
  }
}

/** 该时区在某一绝对时刻的墙上时间各字段。 */
export interface WallParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

export function wallParts(zone: string, instant: number): WallParts {
  const parts = partsFormatter(zone).formatToParts(new Date(instant));
  const num = (type: string): number => {
    const hit = parts.find((p) => p.type === type);
    return hit ? Number(hit.value) : 0;
  };
  return {
    year: num('year'),
    month: num('month'),
    day: num('day'),
    hour: num('hour'),
    minute: num('minute'),
    second: num('second'),
  };
}

/**
 * 该时区在该时刻的 UTC 偏移（分钟，东正西负）。
 *
 * 算法：把墙上时间当成 UTC 再与绝对时刻相减，差值即偏移。
 * 这样不需要解析 "GMT+08:00" 这类字符串，也不会被语言/格式变化影响。
 */
export function offsetAt(zone: string, instant: number): number {
  // 对齐到整秒：formatToParts 没有毫秒，不对齐会让差值是 60000.001 这种脏数
  const aligned = Math.floor(instant / 1000) * 1000;
  const p = wallParts(zone, aligned);
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUTC - aligned) / MINUTE_MS);
}

/** 时区缩写。ICU 可能给 'EDT'，也可能给 'GMT+8'——两者都保留原样。 */
export function abbreviationAt(zone: string, instant: number): string {
  let f = abbrevFormatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' });
    abbrevFormatters.set(zone, f);
  }
  const hit = f.formatToParts(new Date(instant)).find((p) => p.type === 'timeZoneName');
  return hit ? hit.value : zone;
}

/**
 * 是否处于夏令时。
 *
 * 判据：当前偏移 > 该年观测到的最小偏移。
 * 用「最小」而不是「1 月」，是因为南半球（悉尼 1 月是 +11、7 月是 +10）和
 * 负夏令时（都柏林冬季 +0、夏季 +1）都会被「取 1 月」判断反。
 *
 * 已知局限：摩洛哥（Africa/Casablanca）自 2021 年起以 +01 为常规时区，
 * 斋月临时回拨到 +00。这里的「最小偏移」会取到斋月的 +00，
 * 于是斋月判 isDST=false、平时判 true，与该国官方口径相反。
 * 该字段只用于展示，M2 的用例不依赖它；需要精确时按 zone 特判，别改这个通用算法。
 */
export function isDSTAt(zone: string, instant: number): boolean {
  const { year } = wallParts(zone, instant);
  const january = offsetAt(zone, Date.UTC(year, 0, 1));
  const july = offsetAt(zone, Date.UTC(year, 6, 1));
  const standard = Math.min(january, july);
  return offsetAt(zone, instant) > standard;
}

/** 本地时间字段按 UTC 解释出的毫秒数。它不是一个真实的绝对时刻，只是求根的中间量。 */
export function localToAsUTC(local: LocalDateTime): number {
  return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
}

/** 墙上时间与目标本地时间是否完全一致（到分钟）。 */
export function sameLocal(a: WallParts, b: LocalDateTime): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute
  );
}

/**
 * 校验本地时间字段。
 *
 * 必须做日历校验：`Date.UTC(2026, 1, 30)` 会静默滚到 3 月 2 日，
 * 若不拦住，2 月 30 日会被当成一个合法输入解析出一个错误时刻。
 * 注意这跟 DST 缺口不是一回事——那是真实存在的墙钟歧义，这里只是打字错误。
 */
export function validateLocal(local: LocalDateTime): void {
  const { year, month, day, hour, minute } = local;

  if (!Number.isInteger(year) || year < 1970 || year > 2200) {
    throw new RangeError(`year out of supported range: ${year}`);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`month out of range: ${month}`);
  }
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new RangeError(`day out of range: ${day}`);
  }
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RangeError(`hour out of range: ${hour}`);
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new RangeError(`minute out of range: ${minute}`);
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new RangeError(`invalid calendar date: ${year}-${month}-${day}`);
  }
}

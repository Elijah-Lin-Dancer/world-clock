/**
 * 时间区间与时长的**人类可读文本**。
 *
 * 为什么单独成文件：这些函数只依赖 `clock.ts`（Intl 求偏移），**不依赖城市表**。
 * 于是轻量入口 `./time` 也能导出它们 —— 场景指南页要在客户端算出
 * 「北京 17:00–18:00 对应伦敦 09:00–10:00」这样的区间文本，
 * 如果这条路径必须经过 `cities.ts`（309 城、gzip 17.3 KB），
 * 内容页就会平白多背 17 KB（#035 刚把这部分体积消掉）。
 *
 * 一条纪律（沿用 ADR 0003 决策 6 的精神）：**给人看的时刻文本只在 tz-core 生成**。
 * 页面与组件不许自己拼时间字符串，否则「首页写 17:00、指南写 16:00」这类漂移
 * 在架构上就会变得可能。
 */
import type { LocalDateTime } from './types';

/** U+2013，与 ADR 冻结示例里的破折号一致；不要写成连字符 `-`。 */
export const EN_DASH = '–';

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function hhmm(local: { hour: number; minute: number }): string {
  return `${pad2(local.hour)}:${pad2(local.minute)}`;
}

/** 'YYYY-MM-DD'，用于把墙钟日期当键或当标签。 */
export function dateText(local: { year: number; month: number; day: number }): string {
  return `${local.year}-${pad2(local.month)}-${pad2(local.day)}`;
}

/** 墙钟日期差（天）。用 UTC 解析纯日期，不引入任何时区。 */
export function dayDiff(
  local: { year: number; month: number; day: number },
  ref: { year: number; month: number; day: number },
): number {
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
export function timeRangeOnAxis(
  start: { year: number; month: number; day: number; hour: number; minute: number },
  end: { year: number; month: number; day: number; hour: number; minute: number },
  ref: { year: number; month: number; day: number },
  locale: 'zh' | 'en',
): string {
  const ds = dayDiff(start, ref);
  const de = dayDiff(end, ref);

  if (locale === 'zh') {
    const mark = (d: number): string =>
      d === 0
        ? ''
        : d === 1
          ? '次日 '
          : d === -1
            ? '前一天 '
            : d > 1
              ? `${d} 天后 `
              : `${-d} 天前 `;
    const head = mark(ds);
    // 终点相对**起点**标跨日：ds=-1、de=0 时输出
    // 「前一天 20:00–次日 05:00」，而不是含糊的「前一天 20:00–05:00」。
    const mid = mark(de - ds);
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
export function weekdayText(local: LocalDateTime, locale: 'zh' | 'en'): string {
  const asUTC = new Date(Date.UTC(local.year, local.month - 1, local.day));
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(asUTC);
}

/**
 * 时长的可读写法（`1 小时 30 分钟` / `1h 30m`）。
 *
 * 中英的语序与单位不同，所以这里按 locale 分别生成，两边读起来都自然。
 */
export function durationText(minutes: number, locale: 'zh' | 'en'): string {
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

/** UTC 偏移的写法（`UTC+8` / `UTC-03:30`）。 */
export function offsetText(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  return rest === 0 ? `UTC${sign}${hours}` : `UTC${sign}${hours}:${pad2(rest)}`;
}

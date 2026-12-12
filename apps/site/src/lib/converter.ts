/**
 * 时区换算器的数据层（新工具，兴趣驱动扩展）。
 *
 * 与首页的差别（为什么值得单独做一个工具页）：
 * - 首页回答「现在几点 / 什么时候能一起开会」——锚点永远是**此刻**。
 * - 换算器回答「**我指定的某个时刻**，在别处是几点」——锚点是用户输入的墙钟时间。
 *   订机票、约跨洋电话、核对日志时间戳都要这个，首页给不了。
 *
 * 三条约束与全站一致：
 * 1. 时刻解析只走 `tz-core` 的 `resolveLocal`：春季缺口、秋季二义都显式处理，
 *    不在页面里手写「本地时间 = UTC + 偏移」这种会踩夏令时的算式。
 * 2. 给人看的文本走 `Intl`（`time-format.ts`），不在组件里拼日期。
 * 3. 服务端与客户端**同一份实现**：首屏 HTML 由构建期用默认时刻渲染（SEO 可读），
 *    浏览器加载后按用户输入的时刻重算，两者用同一个 `convertAt`。
 */
import {
  asInstant,
  asZoneId,
  firstInstantOf,
  resolveLocal,
  zonedAt,
  type LocalDateTime,
} from '@world-clock/tz-core';
import { dateLong, timeHM } from './time-format';

type Lang = 'zh' | 'zh-CN' | 'en' | 'en-US';

/** 与源地的日历日差（目标日 − 源日），用于「次日 / 前一天」标注。 */
function dayDelta(from: LocalDateTime, to: LocalDateTime): number {
  // 用 UTC 计数消掉各月天数与闰年的差异，且不受任何时区影响。
  const a = Date.UTC(from.year, from.month - 1, from.day);
  const b = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((b - a) / 86_400_000);
}

export interface ConvertRow {
  readonly zone: string;
  /** 目的地墙上时间的 `HH:mm` */
  readonly time: string;
  /** 目的地完整日期（含星期） */
  readonly date: string;
  /** 相对源地的日历日差：-1 前一天 / 0 当天 / +1 次日 */
  readonly dayDelta: number;
  /** UTC 偏移（分钟） */
  readonly offsetMinutes: number;
  /** 时区缩写（JST / EDT） */
  readonly abbreviation: string;
  readonly isDST: boolean;
}

export interface ConvertResult {
  /** 解析出的绝对时刻（epoch ms） */
  readonly instant: number;
  /**
   * 源墙钟时间的解析状态：
   * - exact 唯一；
   * - gap 落在春季缺口（用户输的时间不存在），已前推，UI 要提示；
   * - ambiguous 秋季回拨出现两次，取较早那次，UI 要提示。
   */
  readonly sourceResolution: 'exact' | 'gap' | 'ambiguous';
  readonly skippedMinutes: number;
  readonly rows: readonly ConvertRow[];
  /** 可直接粘贴的结果文本 */
  readonly copyText: string;
}

/** 输入某地在某墙钟时间的时刻，返回在各地的时间对照。 */
export function convertAt(args: {
  readonly fromZone: string;
  readonly local: LocalDateTime;
  readonly toZones: readonly string[];
  readonly lang: Lang;
  /** 源地的展示名，用于可复制文本 */
  readonly fromName: string;
  /** 各目标地的展示名，与 toZones 按位对齐；缺省用时区标识 */
  readonly toNames?: readonly string[];
}): ConvertResult {
  const resolution = resolveLocal(asZoneId(args.fromZone), args.local);
  const instant = firstInstantOf(resolution);
  const lang = args.lang === 'en' || args.lang === 'en-US' ? 'en' : 'zh';
  const sourceIsDST = zonedAt(args.fromZone, instant).local;

  const rows = args.toZones.map((zone) => {
    const t = zonedAt(asZoneId(zone), instant);
    return {
      zone,
      time: timeHM(lang, zone, instant),
      date: dateLong(lang, zone, instant),
      dayDelta: dayDelta(sourceIsDST, t.local),
      offsetMinutes: t.utcOffsetMinutes,
      abbreviation: t.abbreviation,
      isDST: t.isDST,
    } satisfies ConvertRow;
  });

  const sourceLabel = timeHM(lang, args.fromZone, instant);
  const sourceDate = dateLong(lang, args.fromZone, instant);
  const parts = [
    `${args.fromName} ${sourceDate} ${sourceLabel}`,
    ...rows.map((r, i) => {
      const name = args.toNames?.[i] ?? r.zone;
      const day = dayLabel(lang, r.dayDelta);
      return `${name} ${r.time}${day ? ` (${day})` : ''}`;
    }),
  ];
  const copyText = parts.join('\n');

  return {
    instant: instant as number,
    sourceResolution: resolution.kind,
    skippedMinutes: resolution.kind === 'gap' ? resolution.skippedMinutes : 0,
    rows,
    copyText,
  };
}

/** 跨日标注：负数前一天，正数次日。两种语言都给（括号里简短）。 */
export function dayLabel(lang: 'zh' | 'en', delta: number): string {
  if (delta === -1) return lang === 'zh' ? '前一天' : 'previous day';
  if (delta === 1) return lang === 'zh' ? '次日' : 'next day';
  if (delta < -1) return lang === 'zh' ? `前 ${-delta} 天` : `${-delta} days before`;
  if (delta > 1) return lang === 'zh' ? `${delta} 天后` : `+${delta} days`;
  return '';
}

/** 解析输入字符串（YYYY-MM-DD + HH:mm）为本地墙钟时间。校验在调用方，这里只拆。 */
export function parseLocalInput(date: string, time: string): LocalDateTime | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dm || !tm) return null;
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  // 年份范围必须与 tz-core 的 validateLocal 完全一致（1970–2200）。
  // 只挡 0001 不够：1969 / 2201 / 9999 仍会让 resolveLocal 抛 RangeError，
  // 在输入层就挡掉，不把异常留给渲染。
  if (year < 1970 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  // 2026-02-31 这种「格式对、日子不存在」的输入同样拒绝
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day, hour, minute };
}

/**
 * 把时刻格式化成 `<input type="datetime-local">` 需要的 `YYYY-MM-DDTHH:mm`（UTC 墙上时间）。
 * 仅用于把「URL 里的 instant」回填到输入框，不作为展示文本。
 */
export function instantToInputValue(instant: number, zone: string): string {
  const t = zonedAt(asZoneId(zone), asInstant(instant)).local;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.year}-${p(t.month)}-${p(t.day)}T${p(t.hour)}:${p(t.minute)}`;
}

/**
 * 当前时刻在**指定城市**的整点写法，供 `datetime-local` 默认值使用。
 *
 * 不能用 `new Date().toISOString()`：那拿到的是 UTC 墙钟，北京用户会看到
 * 整体偏 8 小时的默认结果，而且在北京时间凌晨还会显示前一天。
 */
export function currentHourInputValue(zone: string, instant: number = Date.now()): string {
  return instantToInputValue(instant, zone).slice(0, 13) + ':00';
}

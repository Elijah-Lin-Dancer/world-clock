/**
 * 下一次时区切换（夏令时开始/结束）。
 *
 * 产品为什么必须有它：跨时区约会的经典事故不是「算错了现在几点」，而是
 * **「约的那天正好换表」**。世界时钟类产品普遍只显示当前偏移，用户拿着
 * 一个两周后的日期去问「那时几点」，没人告诉他那天凌晨少了一小时。
 *
 * 实现：先按天扫描找偏移变化的那一天，再在当天内二分到分钟。
 * 不查 tzdb 的切换表 —— 那需要把 tzdb 的规则数据打进产物（几十 KB），
 * 而 Intl 已经带着它，且系统更新时自动跟上。
 *
 * 一次只扫 400 天：再远的约会不属于「排会」场景，产品也不该假装能预测
 * 十年后某国会不会改规则（历史上改得挺勤）。
 */
import { offsetAt } from './internal';
import type { Instant } from './types';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SEARCH_DAYS = 400;

export interface ZoneTransition {
  /** 切换发生的时刻（新偏移生效的那一刻） */
  readonly at: Instant;
  /** 切换前偏移（分钟，东正） */
  readonly offsetBefore: number;
  /** 切换后偏移（分钟，东正） */
  readonly offsetAfter: number;
}

/**
 * 求 `from` 之后的下一次偏移变化。没有（无夏令时地区、或 400 天内没有）返回 `null`。
 *
 * 返回的 `at` 精度为 1 分钟。真实切换都在整点或半点，所以这就是精确值。
 */
export function nextTransition(zone: string, from: Instant | number): ZoneTransition | null {
  const start = typeof from === 'number' ? from : Number(from);
  let prevOffset = offsetAt(zone, start);

  for (let day = 1; day <= SEARCH_DAYS; day += 1) {
    const probe = start + day * DAY_MS;
    const offset = offsetAt(zone, probe);
    if (offset === prevOffset) continue;

    // 变化落在 (probe - 1 天, probe] 里，二分到分钟
    let lo = probe - DAY_MS; // 此刻偏移仍是 prevOffset
    let hi = probe; // 此刻偏移已是 offset
    while (hi - lo > 60_000) {
      const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000;
      if (mid <= lo) break;
      if (offsetAt(zone, mid) === prevOffset) lo = mid;
      else hi = mid;
    }
    // lo 是旧偏移的最后一分钟，hi 是新偏移的第一分钟
    const at = (Math.floor(hi / 60_000) * 60_000) as Instant;
    return { at, offsetBefore: prevOffset, offsetAfter: offset };
  }

  return null;
}

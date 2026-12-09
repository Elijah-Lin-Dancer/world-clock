/**
 * 「某个绝对时刻在某地是什么墙上时间」—— 时间计算的全部，**不含城市表**。
 *
 * 为什么单独一个文件：城市页要显示「现在几点」，但它不需要 305 条城市数据。
 * 两者放在同一个模块里，Rollup 会把整份城市表打进 260 多个内容页的包里
 * （实测 19.7 KB gzip，其中 17 KB 是永远不会被调用的城市名）。
 *
 * 所以这里只依赖 `internal.ts`（Intl 封装）：从 `@world-clock/tz-core/time` 进来
 * 拿到的是纯计算，从包根进来拿到的是全部能力。两条入口指向同一份实现。
 */
import {
  assertZone,
  localToAsUTC,
  MS_PER_MINUTE,
  offsetAt,
  sameLocal,
  validateLocal,
  wallParts,
  abbreviationAt,
  isDSTAt,
} from './internal';
import type { Instant, LocalDateTime, LocalResolution, LocalTime, ZoneId } from './types';

export * from './types';

/* ── 类型收窄辅助 ─────────────────────────────────────── */

export function asInstant(epochMs: number): Instant {
  return epochMs as Instant;
}

export function asZoneId(name: string): ZoneId {
  return name as ZoneId;
}

/** 唯一允许读取当前时间的地方。页面与组件禁止直接 `Date.now()`。 */
export function nowInstant(): Instant {
  return Date.now() as Instant;
}

/* ── 单点查询 ─────────────────────────────────────────── */

export function zonedAt(zone: ZoneId | string, at: Instant): LocalTime {
  assertZone(zone);
  const parts = wallParts(zone, at);
  return {
    zone: asZoneId(zone),
    instant: at,
    local: {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      hour: parts.hour,
      minute: parts.minute,
    },
    utcOffsetMinutes: offsetAt(zone, at),
    abbreviation: abbreviationAt(zone, at),
    isDST: isDSTAt(zone, at),
  };
}

/**
 * 取「墙钟时间」对应的代表时刻。
 *
 * 二义时取**较早**的那一个：工作时段起点落在回拨区间说明这一天刚开始上班，
 * 取晚会把整个区间整体后移一小时。该选择会被 `dstAmbiguous` 标出来，供上层提示用户。
 *
 * 为什么放在 `clock.ts`：它只依赖 `LocalResolution`，所以 `overlap.ts`（重叠求交）
 * 与 `index.ts`（可复制文本）都能用，不产生循环依赖，也不把城市表拖进轻量入口。
 */
export function firstInstantOf(resolution: LocalResolution): Instant {
  return resolution.kind === 'ambiguous' ? resolution.instants[0] : resolution.instant;
}

/**
 * 把「某地某墙上时间」反解为绝对时刻。
 *
 * 三种结果都显式返回（ADR 0003 决策 2），因为静默处理任何一种都会导致会议约错一小时：
 * - `exact` 唯一解
 * - `gap` 该墙上时间不存在（春季前跳），已按原分钟数前移到跳变之后
 * - `ambiguous` 该墙上时间出现两次（秋季回拨），返回早晚两个，**不替调用方选**
 *
 * 实现要点：把本地时间当作 UTC 得到 `asUTC`，再用真实偏移反推候选时刻，
 * 最后用 `wallParts` 回读验证。偏移全部来自 Intl，不查表、不写常量。
 */
export function resolveLocal(zone: ZoneId | string, local: LocalDateTime): LocalResolution {
  assertZone(zone);
  validateLocal(local);

  const asUTC = localToAsUTC(local);

  // 探测跨过整个跳变窗口的若干点，收集真实出现过的偏移。
  // ±26 小时足以覆盖最极端的 +14 / -11 与 2 小时跳变叠加的情况。
  const probeHours = [-26, -12, -6, 0, 6, 12, 26];
  const offsets = [
    ...new Set(probeHours.map((h) => offsetAt(zone, asUTC + h * 60 * MS_PER_MINUTE))),
  ];

  const hits: number[] = [];
  for (const offset of offsets) {
    const candidate = asUTC - offset * MS_PER_MINUTE;
    if (sameLocal(wallParts(zone, candidate), local)) {
      hits.push(candidate);
    }
  }

  if (hits.length === 1) {
    return { kind: 'exact', instant: asInstant(hits[0]) };
  }

  if (hits.length >= 2) {
    const ordered = [...new Set(hits)].sort((a, b) => a - b);
    return { kind: 'ambiguous', instants: [asInstant(ordered[0]), asInstant(ordered[1])] };
  }

  // 没有任何候选能回读到这个墙上时间 → 落在春季缺口的被跳过区间里。
  // 用「跳变前」的偏移反推，结果的墙上时间恰好是原分钟数 + 缺口长度，
  // 例如纽约 02:30 → 03:30，符合「保持分钟数、整体前移」的直觉。
  const ordered = [...offsets].sort((a, b) => a - b);
  const before = ordered[0];
  const after = ordered[ordered.length - 1];
  return {
    kind: 'gap',
    instant: asInstant(asUTC - before * MS_PER_MINUTE),
    skippedMinutes: after - before,
  };
}

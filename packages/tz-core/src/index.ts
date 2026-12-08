/**
 * `tz-core` 的公开接口（ADR 0003 决策 5，**已冻结**）。
 *
 * 第一批只冻结契约：除 `asInstant` / `asZoneId` / `nowInstant` 外全部 throw。
 * 第二批才填实现 —— 先让测试红，再让它绿，这是刻意的顺序。
 */
import type {
  CityMeta,
  FormatOptions,
  Instant,
  LocalDateTime,
  LocalResolution,
  LocalTime,
  OverlapQuery,
  OverlapSlot,
  ZoneId,
} from './types';

export * from './types';

/** tzdata 版本，写进验收记录使「环境不同」可追溯（ADR 0003 决策 3）。 */
export const TZDATA_VERSION = 'unresolved';

function notImplemented(fn: string): never {
  throw new Error(`not implemented: ${fn}`);
}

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

export function zonedAt(_zone: ZoneId | string, _at: Instant): LocalTime {
  return notImplemented('zonedAt');
}

export function resolveLocal(_zone: ZoneId | string, _local: LocalDateTime): LocalResolution {
  return notImplemented('resolveLocal');
}

/* ── 重叠工作时段 ─────────────────────────────────────── */

export function findOverlap(_query: OverlapQuery): readonly OverlapSlot[] {
  return notImplemented('findOverlap');
}

/* ── 人类可读文本 ─────────────────────────────────────── */

export function formatSlot(_slot: OverlapSlot, _options: FormatOptions): string {
  return notImplemented('formatSlot');
}

/* ── 元数据 ───────────────────────────────────────────── */

export function listCities(): readonly CityMeta[] {
  return notImplemented('listCities');
}

export function searchCities(
  _keyword: string,
  _options?: { locale?: 'zh' | 'en'; limit?: number },
): readonly CityMeta[] {
  return notImplemented('searchCities');
}

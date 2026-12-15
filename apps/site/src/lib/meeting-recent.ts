/**
 * 会议页「最近的城市组合」—— 只存城市，不存日期与工作内容。
 *
 * 日期每天会变，带回来就是一场过期会议；城市组合才是用户真正会重复用的东西。
 * 所有读写都吞掉异常：隐私模式、手改过的存档或满配额都不能让规划器白屏。
 */

export const RECENT_STORAGE_KEY = 'world-clock.meeting.recent.v1';
export const RECENT_LIMIT = 4;
export const MAX_RECENT_CITIES = 6;

export interface RecentCities {
  readonly values: readonly string[];
  readonly usedAt: number;
}

/** zone 或 `~slug`；只挡明显坏值，城市是否真实存在由页面再核。 */
function validValue(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100) return false;
  return value.startsWith('~')
    ? /^~[a-z0-9-]+$/.test(value)
    : /^[A-Za-z0-9_+\-/]+$/.test(value);
}

function cleanValues(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_RECENT_CITIES) return null;
  const values = value.filter(validValue);
  return values.length === value.length ? [...values] : null;
}

/** 坏 JSON / 旧结构 / 手改值一律降级成能用的部分，绝不抛出。 */
export function parseRecent(raw: string | null): RecentCities[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    const entries: RecentCities[] = [];
    for (const item of data) {
      if (typeof item !== 'object' || item === null) continue;
      const record = item as Record<string, unknown>;
      const values = cleanValues(record.values);
      if (!values) continue;
      const key = values.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({
        values,
        usedAt: typeof record.usedAt === 'number' && Number.isFinite(record.usedAt) && record.usedAt > 0
          ? record.usedAt
          : 0,
      });
      if (entries.length >= RECENT_LIMIT) break;
    }
    return entries;
  } catch {
    return [];
  }
}

export function serializeRecent(entries: readonly RecentCities[]): string {
  return JSON.stringify(entries.slice(0, RECENT_LIMIT).map((entry) => ({
    values: [...entry.values],
    usedAt: entry.usedAt,
  })));
}

/** 最新一组放最前；同组只更新时间，不重复占一行。输入不被修改。 */
export function rememberRecent(
  entries: readonly RecentCities[],
  values: readonly string[],
  now: number = Date.now(),
): RecentCities[] {
  const clean = cleanValues(values);
  if (!clean) return [...entries];
  const key = clean.join(',');
  return [
    { values: clean, usedAt: now },
    ...entries.filter((entry) => entry.values.join(',') !== key),
  ].slice(0, RECENT_LIMIT);
}

/** 两城用 ↔，多城用 ·；不做「+2」折叠，恢复前要看清是谁。 */
export function recentLabel(names: readonly string[]): string {
  return names.join(names.length === 2 ? ' ↔ ' : ' · ');
}

export function readRecent(): RecentCities[] {
  try {
    return parseRecent(localStorage.getItem(RECENT_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function rememberInStorage(values: readonly string[], now: number = Date.now()): RecentCities[] {
  try {
    const before = parseRecent(localStorage.getItem(RECENT_STORAGE_KEY));
    const after = rememberRecent(before, values, now);
    localStorage.setItem(RECENT_STORAGE_KEY, serializeRecent(after));
    return after;
  } catch {
    // 写不进去就不展示「已记住」的假象；本次规划照常可用。
    return [];
  }
}

export function clearRecent(): RecentCities[] {
  try {
    localStorage.removeItem(RECENT_STORAGE_KEY);
  } catch {
    // 隐私模式：界面清空即可。
  }
  return [];
}

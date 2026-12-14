/**
 * 成就阈值与「已看过」状态的共享定义。
 *
 * 护照页和每日挑战结果页必须用同一套徽章键：否则同一个「10 cities」在一个入口
 * 弹过、另一个入口又弹一次，或者分享卡上的亮点数量对不上。
 * 这里只放零 DOM 的定义与 localStorage 小工具，页面各自负责渲染。
 */

export const ACHIEVEMENT_SEEN_KEY = 'world-clock.achievement-seen.v1';

/** 城市数徽章；最后再追加「全部城市」，总数由调用方传入。 */
export const ACHIEVEMENT_COUNT_TARGETS = [1, 10, 50, 100, 250, 500] as const;
export const ACHIEVEMENT_CONTINENT_TARGET = 5;

export type AchievementKind = 'count' | 'continents';

export interface AchievementKey {
  readonly kind: AchievementKind;
  readonly target: number;
}

export interface AchievementView extends AchievementKey {
  readonly earned: boolean;
}

export type AchievementDefinition = AchievementKey;

/** 8 个徽章：城市数 1 / 10 / 50 / 100 / 250 / 500、5 大洲、全部城市。 */
export function achievementDefinitions(total: number): readonly AchievementDefinition[] {
  const all = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const definitions: AchievementDefinition[] = ACHIEVEMENT_COUNT_TARGETS.map((target) => ({
    kind: 'count',
    target,
  }));
  definitions.push({ kind: 'continents', target: ACHIEVEMENT_CONTINENT_TARGET });
  if (all > 0 && !definitions.some((badge) => badge.kind === 'count' && badge.target === all)) {
    definitions.push({ kind: 'count', target: all });
  }
  return definitions;
}

export function achievementKey(badge: AchievementKey): string {
  return `${badge.kind}:${badge.target}`;
}

/** `before` 里已经点亮的徽章视为「看过」，返回 `after` 里新亮起的那些。 */
export function freshAchievements<T extends AchievementView>(
  before: readonly T[],
  after: readonly T[],
): T[] {
  const seen = new Set(before.filter((badge) => badge.earned).map(achievementKey));
  return after.filter((badge) => badge.earned && !seen.has(achievementKey(badge)));
}

/** 解析 localStorage 里的字符串；坏值返回 null，和「从未记录」区分开。 */
export function parseAchievementSeen(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : null;
  } catch {
    return null;
  }
}

/** 写成去重后的键数组；同一徽章反复出现也只记一次。 */
export function serializeAchievementSeen(entries: readonly (AchievementKey | string)[]): string {
  const keys = entries.map((entry) => (typeof entry === 'string' ? entry : achievementKey(entry)));
  return JSON.stringify([...new Set(keys)]);
}

export function readAchievementSeen(): string[] | null {
  try {
    return parseAchievementSeen(localStorage.getItem(ACHIEVEMENT_SEEN_KEY));
  } catch {
    return null;
  }
}

export function writeAchievementSeen(entries: readonly (AchievementKey | string)[]): void {
  try {
    localStorage.setItem(ACHIEVEMENT_SEEN_KEY, serializeAchievementSeen(entries));
  } catch {
    // 隐私模式：提示照常显示，只是下次无法记住已看过哪些徽章。
  }
}

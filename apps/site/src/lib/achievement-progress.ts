/**
 * 首页 dock 与城市时钟共用的「当前有哪些徽章」计算。
 *
 * 这里不碰 DOM，也不认识任何页面文案：只把「已盖章 slug」换算成
 * 进度和 8 个徽章的点亮状态，页面自己决定要不要提示、提示长什么样。
 */
import {
  achievementDefinitions,
  achievementKey,
  readAchievementSeen,
  writeAchievementSeen,
  type AchievementKey,
  type AchievementView,
} from './achievements';
import { achievementEarned, passportProgress, type PassportProgress } from './passport';

export interface AchievementSnapshot {
  readonly progress: PassportProgress;
  readonly badges: readonly AchievementView[];
}

/** 城市数阈值之外，徽章名称也要由同一套规则决定，避免两个入口叫法不同。 */
export function achievementSnapshot(
  total: number,
  slugs: readonly string[],
  continentOf: (slug: string) => string | undefined,
): AchievementSnapshot {
  const progress = passportProgress(slugs, continentOf);
  const badges = achievementDefinitions(total).map((definition) => ({
    ...definition,
    earned: achievementEarned(definition.kind, definition.target, progress),
  }));
  return { progress, badges };
}

export interface BadgeProgressView {
  /** 当前进度（城市数或大洲数） */
  readonly current: number;
  /** 这枚徽章的目标 */
  readonly target: number;
  /** 还差多少，已达成时为 0 */
  readonly gap: number;
  /** 0–1，只用于画进度条 */
  readonly ratio: number;
}

/**
 * 一枚徽章的进度。收集卡的说明行、护照页的徽章格、将来的任何入口
 * 都从这里取数，免得某处又自己写一遍「大洲算 continents」。
 */
export function badgeProgress(badge: AchievementKey, progress: PassportProgress): BadgeProgressView {
  if (!Number.isFinite(badge.target) || badge.target <= 0) {
    return { current: 0, target: 0, gap: 0, ratio: 0 };
  }
  const current = badge.kind === 'continents' ? progress.continents : progress.cities;
  return {
    current,
    target: badge.target,
    gap: Math.max(0, badge.target - current),
    ratio: Math.min(1, Math.max(0, current / badge.target)),
  };
}

/** 返回 i18n 键；调用方负责补 `{n}` 和本地化。 */
export function achievementLabelKey(badge: AchievementKey, total: number): string {
  if (badge.kind === 'continents') return 'passport.achContinents';
  if (badge.target === 1) return 'passport.achFirst';
  if (badge.target === total) return 'passport.achAll';
  return `passport.ach${badge.target}`;
}

/**
 * 把这次新亮的徽章记为「看过」。第一次记录时把当前已亮的全部记为看过，
 * 避免之后进护照页把历史徽章再补弹一遍；已有记录时只追加这次新亮的。
 */
export function rememberFreshAchievements(
  fresh: readonly AchievementView[],
  after: readonly AchievementView[],
): void {
  const stored = readAchievementSeen();
  const seen = new Set(stored ?? []);
  if (stored === null) {
    for (const badge of after) {
      if (badge.earned) seen.add(achievementKey(badge));
    }
  } else {
    for (const badge of fresh) seen.add(achievementKey(badge));
  }
  writeAchievementSeen([...seen]);
}

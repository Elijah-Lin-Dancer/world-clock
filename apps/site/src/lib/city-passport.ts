/**
 * 城市页底部的护照进度条——只回答「要不要显示、显示哪几个数字」。
 *
 * 为什么单独一层而不是直接写在 CityPage.astro 里：
 * 1. 这条进度条必须和护照页、首页提示用同一套徽章规则（`achievementSnapshot`），
 *    否则「城市页说 3/8、护照页说 4/8」这种矛盾迟早出现；
 * 2. 「零印章不显示」是产品决定，不是渲染细节——空进度条对第一次来的人只是噪音，
 *    把它写成一个可测试的返回值，比藏在模板的 `if` 里更难被误改。
 *
 * 不碰 DOM、不带文案：徽章叫什么仍由 i18n 决定。
 */
import { achievementLabelKey, achievementSnapshot, badgeProgress } from './achievement-progress';
import type { AchievementView } from './achievements';

export interface CityPassportNext {
  /** 按顺序第一枚还没点亮的徽章 */
  readonly badge: AchievementView;
  /** 这枚徽章当前的进度（城市数或大洲数） */
  readonly current: number;
  /** 还差多少（徽章目标 − 当前） */
  readonly gap: number;
}

export interface CityPassportStrip {
  /** 已盖章城市数 */
  readonly cities: number;
  /** 已点亮的大洲数（「五大洲」那枚的进度） */
  readonly continents: number;
  /** 已点亮的徽章数 */
  readonly earned: number;
  /** 徽章总数（当前 8 枚） */
  readonly badgeCount: number;
  readonly badges: readonly AchievementView[];
  /**
   * 下一枚要追的徽章。全部点亮时为 `null`。
   *
   * 收集卡上那行「Next: 50 cities · 38 to go」就靠它——比列一排没有上下文的
   * 数字更能说明「下一步该干什么」，而且不需要另开一个页面去解释。
   */
  readonly next: CityPassportNext | null;
}

/**
 * 没有任何印章时返回 `null`，调用方据此保持整条隐藏。
 * 有印章才值得占页面底部的一行——这条是「回执」，不是「广告」。
 */
export function cityPassportStrip(
  total: number,
  slugs: readonly string[],
  continentOf: (slug: string) => string | undefined,
): CityPassportStrip | null {
  if (slugs.length === 0) return null;
  const snapshot = achievementSnapshot(total, slugs, continentOf);
  const { cities, continents } = snapshot.progress;
  const badge = snapshot.badges.find((entry) => !entry.earned) ?? null;
  const current = badge ? (badge.kind === 'continents' ? continents : cities) : cities;
  return {
    cities,
    continents,
    earned: snapshot.badges.filter((entry) => entry.earned).length,
    badgeCount: snapshot.badges.length,
    badges: snapshot.badges,
    next: badge ? { badge, current, gap: Math.max(0, badge.target - current) } : null,
  };
}

/** 供进度轨复用：徽章叫法与进度只有一处定义，别在客户端再抄一份。 */
export { achievementLabelKey, badgeProgress };

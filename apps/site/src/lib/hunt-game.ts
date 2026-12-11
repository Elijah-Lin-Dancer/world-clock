/**
 * 猎时钟 —— 球体主页的挑战玩法（批次4）。
 *
 * 规则：给一个「当地时刻」线索，玩家在球上点出满足条件的城市。
 * 候选 = 答案 + 干扰，全部是真实城市、真实当前时刻——判定走 tz-core
 * 的 zonedAt，与站点其它地方同一份时间事实，绝不为游戏伪造时间。
 *
 * 纯函数，无 DOM：出题/判定/计分全部可测。
 * UI（题目卡、点球判定、光效反馈）在 GlobeHome.astro。
 */

import { zonedAt, type CityMeta, type Instant } from '@world-clock/tz-core';

/** 一轮的题目数与命数 */
export const HUNT_ROUNDS = 5;
export const HUNT_LIVES = 3;
/** 球上候选城市数（答案 1–2 个 + 干扰，太多会挤爆标签避让） */
export const HUNT_OPTIONS = 6;
/** 基础分 + 连击加成 */
export const HUNT_BASE_SCORE = 10;
export const HUNT_STREAK_BONUS = 5;

export interface HuntOption {
  readonly slug: string;
  readonly city: string;
  readonly zone: string;
  readonly lat: number;
  readonly lng: number;
  /** 出题那一刻的当地小时（只用于判定与答案核对，不上屏——上屏就是泄题） */
  readonly hour: number;
  readonly isAnswer: boolean;
}

export interface HuntQuestion {
  readonly targetHour: number;
  /** 选项顺序已打乱，UI 直接按数组顺序放球 */
  readonly options: readonly HuntOption[];
}

/**
 * 可注入的伪随机（测试用固定序列；运行时传 Math.random）。
 * 返回 [0, 1)。
 */
export type Rng = () => number;

function localHour(zone: string, now: Instant): number {
  return zonedAt(zone, now).local.hour;
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * 出一题。
 *
 * 策略：随机挑一个目标小时，在候选池里找「当前正是这个小时」的城市做答案；
 * 答案不够（候选池太小 / 该小时没城市）就换一个目标小时重试，最多试 12 次。
 * 干扰城市刻意选**答案的邻近小时**（±1h 内优先）——难度来自「看起来很像」，
 * 而不是「 randomly 乱放一个明显不对的」。
 *
 * 候选池为空返回 null（调用方降级：不出题，而不是给一个无解题）。
 */
export function makeQuestion(
  now: Instant,
  pool: readonly CityMeta[],
  rng: Rng = Math.random,
): HuntQuestion | null {
  if (pool.length < HUNT_OPTIONS) return null;

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const targetHour = Math.floor(rng() * 24);
    const byHour = pool.filter((c) => localHour(c.zone, now) === targetHour);
    if (byHour.length === 0) continue;

    const answers = shuffle(byHour, rng).slice(0, byHour.length >= 2 && rng() < 0.4 ? 2 : 1);
    const answerSlugs = new Set(answers.map((c) => c.slug));

    // 干扰：邻近小时优先（±1h → ±2h → 其余），难度来自相似而非随机。
    // 必须排除「当前也是目标小时」的城市——它们在事实上也是答案，
    // 放上去当干扰就是给玩家挖坑（点了会被误判，测试抓过这个 bug）。
    const distractorPool = pool.filter(
      (c) => !answerSlugs.has(c.slug) && localHour(c.zone, now) !== targetHour,
    );
    const near = distractorPool.filter((c) => {
      const h = localHour(c.zone, now);
      const diff = Math.abs(((h - targetHour + 36) % 24) - 12);
      return diff >= 10; // 环形距离 ≤2h
    });
    const far = distractorPool.filter((c) => !near.includes(c));
    const ordered = [...shuffle(near, rng), ...shuffle(far, rng)];

    const need = HUNT_OPTIONS - answers.length;
    const distractors = ordered.slice(0, need);
    if (distractors.length < need) continue; // 干扰不够，换目标小时

    const options = shuffle(
      [
        ...answers.map((c) => opt(c, now, true)),
        ...distractors.map((c) => opt(c, now, false)),
      ],
      rng,
    );
    return { targetHour, options };
  }
  return null;
}

function opt(c: CityMeta, now: Instant, isAnswer: boolean): HuntOption {
  return {
    slug: c.slug,
    city: c.city,
    zone: c.zone,
    lat: c.lat,
    lng: c.lng,
    hour: localHour(c.zone, now),
    isAnswer,
  };
}

/**
 * 判定。slug 在答案集里 → 对；否则错。
 * 返回被点城市的当地小时（UI 用于「不对，那里是 HH 点」的反馈）。
 */
export function judge(
  question: HuntQuestion,
  slug: string,
  now: Instant,
): { correct: boolean; pickedHour: number | null } {
  const picked = question.options.find((o) => o.slug === slug);
  if (!picked) return { correct: false, pickedHour: null };
  return { correct: picked.isAnswer, pickedHour: localHour(picked.zone, now) };
}

/** 计分：基础分 + 连击加成 */
export function scoreOf(streakBefore: number): number {
  return HUNT_BASE_SCORE + streakBefore * HUNT_STREAK_BONUS;
}

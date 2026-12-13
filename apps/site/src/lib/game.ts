/**
 * 时差挑战与城市解锁的**全部逻辑**——纯函数，不碰 DOM、不碰 localStorage 读写。
 *
 * 为什么游戏化要写成可测函数：
 * 1. 题目必须**对**。一道答案错的题会让用户怀疑整个产品的时间计算，
 *    而这不是「小 bug」，是把核心信任砸了；
 * 2. 题目必须**每天一样**。同一天两个人打开看到不同题、刷新换一道题，
 *    就不叫「每日挑战」了，也没法在群里比分数；
 * 3. 进度存 localStorage，读到的可能是上个版本、被手改过、或干脆是垃圾字符串，
 *    这些都要能兜住而不是让页面白屏。
 *
 * 只做 S4 三件套里的两件（挑战 + 解锁）。不做「连续打卡」：
 * 一个查时间的工具没有任何理由要求你每天回来，那条曲线只能靠愧疚感维持，
 * 而 R8 已经写明「游戏化做过头，工具站变手游」是明令要防的风险。
 */
import {
  asInstant,
  firstInstantOf,
  listCities,
  resolveLocal,
  zonedAt,
  type CityMeta,
  type Instant,
} from '@world-clock/tz-core';

// 进度存储单独一个模块（不依赖城市表），这里转出保持 `./game` 单一入口
export {
  STORAGE_KEY,
  EMPTY_STATE,
  parseState,
  serializeState,
  unlockCity,
  recordDaily,
  todayKey,
  msUntilTomorrow,
  type GameState,
} from './game-storage';

/* ── 确定性随机 ───────────────────────────────────────── */

/** FNV-1a：把 "2026-12-09" 这样的日期串变成种子 */
export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32：32 位状态、分布够用、实现只有五行 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── 题目 ─────────────────────────────────────────────── */

export interface ChallengeQuestion {
  /** 出题城市（给定它的当地时间） */
  readonly askZone: string;
  readonly askCity: string;
  /** 用于城市护照盖章；城市名可能重名，slug 不会 */
  readonly askSlug: string;
  /** 要你回答的城市 */
  readonly answerZone: string;
  readonly answerCity: string;
  readonly answerSlug: string;
  /** 出题时刻（绝对时刻，等于当天 09:00 在 askZone） */
  readonly at: Instant;
  /** `HH:mm` 候选，含正确答案 */
  readonly options: readonly string[];
  readonly answerIndex: number;
  /** 难度 1–3（S4 扩展）：纯装饰性提示，不参与计分——不做积分商城（R8） */
  readonly level: 1 | 2 | 3;
}

/**
 * 难度分级：给「这题为什么难」一个可解释的规则，而不是拍脑袋。
 *
 * - **1**：整小时时差且 ≤5 小时——心算一次就到
 * - **2**：半小时/45 分钟偏移（印度 +5:30 一类，要先想偏移再换算）或 5–9 小时
 * - **3**：≥9 小时（反直觉地跨过大半个地球）或**答案跨日**（「那边是前一天/后一天」）
 */
export function difficultyLevel(diffMinutes: number, crossDay: boolean): 1 | 2 | 3 {
  const abs = Math.abs(diffMinutes);
  if (crossDay || abs >= 9 * 60) return 3;
  if (abs % 60 !== 0 || abs >= 5 * 60) return 2;
  return 1;
}

const poolCache = new Map<string, readonly CityMeta[]>();

/**
 * 出题池：人口 ≥ 80 万或已被推荐的时区，按人口降序取前 40。
 *
 * 不收全部 309 个：一道「恩吉鲁穆德现在几点」的题考的是地理知识，不是时差能力。
 * 40 个城市够出题、又都在用户认得的范围内。
 */
function poolFor(lang: 'zh' | 'en'): readonly CityMeta[] {
  const hit = poolCache.get(lang);
  if (hit) return hit;
  const all = listCities({ locale: lang })
    .filter((c) => c.featured || c.population >= 800_000)
    .slice(0, 40);
  poolCache.set(lang, all);
  return all;
}

/** 当天 09:00 在 `zone` 的绝对时刻。落在夏令时缺口时 resolveLocal 已前移到跳变后 */
function morningIn(zone: string, dayKey: string): Instant {
  const [year, month, day] = dayKey.split('-').map(Number);
  const resolution = resolveLocal(zone, { year: year!, month: month!, day: day!, hour: 9, minute: 0 });
  return firstInstantOf(resolution);
}

function hmOf(zone: string, at: Instant): string {
  const { hour, minute } = zonedAt(zone, at).local;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * 生成某一天的挑战题。
 *
 * 规则：
 * - 出题城市与回答城市时差 1–12 小时（0 小时的题没有意义，>12 小时会让选项过于随机）
 * - 出题时刻固定为当地 **09:00**：「上班时间换算」才是用户真正要练的动作
 * - 干扰项由**真实时刻平移**得出（±1h、±2h、±3h、±12h），所以它们看起来都像真的；
 *   不用「正确答案 ±1」这种假选项，否则用户靠量级就能猜对
 */
export function dailyChallenges(dayKey: string, lang: 'zh' | 'en', count = 5): readonly ChallengeQuestion[] {
  const pool = poolFor(lang);
  if (pool.length < 4) return [];

  // 种子**不含语言**：同一天的挑战在每个语言下是同一套题，
  // 中英文同事对着同一份题比分数才有意义（城市名各自本地化，时区与答案完全一致）
  const rng = seededRandom(hashSeed(`${dayKey}|challenge`));
  const picked = new Set<string>();
  const questions: ChallengeQuestion[] = [];
  const shifted = [60, -60, 120, -120, 180, -180, 720, -720];

  let guard = 0;
  while (questions.length < count && guard < count * 60) {
    guard += 1;
    const ask = pool[Math.floor(rng() * pool.length)]!;
    const answer = pool[Math.floor(rng() * pool.length)]!;
    if (ask.zone === answer.zone) continue;

    const at = morningIn(ask.zone, dayKey);
    const askOffset = zonedAt(ask.zone, at).utcOffsetMinutes;
    const answerOffset = zonedAt(answer.zone, at).utcOffsetMinutes;
    const diffHours = Math.abs(answerOffset - askOffset) / 60;
    if (diffHours < 1 || diffHours > 12) continue;

    // 同一天不出重复的组合（正反两面算同一题）
    const pairKey = [ask.zone, answer.zone].sort().join('|');
    if (picked.has(pairKey)) continue;
    picked.add(pairKey);

    // 难度：时差非整点（半/45 分钟偏移）升档；答案跨日（当地日期与出题日不同）是最高档
    const answerAt = zonedAt(answer.zone, at).local;
    const askAt = zonedAt(ask.zone, at).local;
    const crossDay =
      answerAt.day !== askAt.day || answerAt.month !== askAt.month || answerAt.year !== askAt.year;
    const level = difficultyLevel(Math.abs(answerOffset - askOffset), crossDay);

    const correct = hmOf(answer.zone, at);
    const options = [correct];
    for (const delta of shifted) {
      if (options.length >= 4) break;
      const candidate = hmOf(answer.zone, asInstant(at + delta * 60_000));
      if (!options.includes(candidate)) options.push(candidate);
    }
    // 极端情况（如 ±12h 与某个 ±1h 撞车）兜底：补足到 4 个
    for (let extra = 30; options.length < 4 && extra < 24 * 60; extra += 30) {
      const candidate = hmOf(answer.zone, asInstant(at + extra * 60_000));
      if (!options.includes(candidate)) options.push(candidate);
    }

    // Fisher–Yates，用同一个 rng：同一天、同一语言，选项顺序永远一致
    for (let i = options.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [options[i], options[j]] = [options[j]!, options[i]!];
    }

    questions.push({
      askZone: ask.zone,
      askCity: ask.city,
      askSlug: ask.slug,
      answerZone: answer.zone,
      answerCity: answer.city,
      answerSlug: answer.slug,
      at,
      options,
      answerIndex: options.indexOf(correct),
      level,
    });
  }

  return questions;
}

/** 答案解释用：两个城市此刻各自的钟面与偏移差 */
export function explain(question: ChallengeQuestion): {
  askTime: string;
  answerTime: string;
  diffMinutes: number;
} {
  const askOffset = zonedAt(question.askZone, question.at).utcOffsetMinutes;
  const answerOffset = zonedAt(question.answerZone, question.at).utcOffsetMinutes;
  return {
    askTime: hmOf(question.askZone, question.at),
    answerTime: hmOf(question.answerZone, question.at),
    diffMinutes: answerOffset - askOffset,
  };
}

/**
 * 游戏进度（localStorage）—— **不依赖任何时区数据**。
 *
 * 单独一个文件是为了让「只想记一笔已解锁城市」的页面（首页、城市索引）
 * 不必把 309 条城市表拖进产物。和 `tz-core/time` 是同一个教训：
 * 一个 import 写错，就是一个 17 KB 的包。
 *
 * 所有函数都不抛错：localStorage 里可能是手改过的、上个版本的、别人站点的值，
 * 读不懂就当新用户——绝不能因此让页面白掉。
 */

export const STORAGE_KEY = 'world-clock.game.v1';

/** 全部 921 座城 + 未来余量；旧上限 500 会让护照永远停在 500/921 */
export const MAX_UNLOCKED = 1000;

export interface GameState {
  /** 已解锁的城市 slug（「真的拿来比过」的城市） */
  readonly unlocked: readonly string[];
  /** 每日挑战的历史最好成绩：dayKey → 答对数 */
  readonly daily: Readonly<Record<string, number>>;
  /** 单次挑战的最佳连对（不是天数，别把「打卡」偷渡进来） */
  readonly bestStreak: number;
}

export const EMPTY_STATE: GameState = { unlocked: [], daily: {}, bestStreak: 0 };

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, MAX_UNLOCKED) : [];
}

/**
 * 解析 localStorage 里的字符串。**永远不抛错**：
 * 用户可能手改过、可能来自旧版本、可能是别的站点串进来的值。
 * 读不懂就当新用户，绝不因此让页面白掉。
 */
export function parseState(raw: string | null): GameState {
  if (!raw) return EMPTY_STATE;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return EMPTY_STATE;
  }
  if (typeof data !== 'object' || data === null) return EMPTY_STATE;
  const record = data as Record<string, unknown>;

  const daily: Record<string, number> = {};
  if (typeof record.daily === 'object' && record.daily !== null) {
    for (const [key, value] of Object.entries(record.daily as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(key) && typeof value === 'number' && value >= 0) {
        daily[key] = Math.min(99, Math.floor(value));
      }
    }
  }

  const bestStreak =
    typeof record.bestStreak === 'number' && record.bestStreak >= 0 ? Math.floor(record.bestStreak) : 0;

  return { unlocked: stringArray(record.unlocked), daily, bestStreak };
}

export function serializeState(state: GameState): string {
  return JSON.stringify({
    unlocked: [...new Set(state.unlocked)].slice(0, MAX_UNLOCKED),
    daily: state.daily,
    bestStreak: state.bestStreak,
  });
}

/** 解锁一座城市。返回新状态（不可变，方便比较是否有变化） */
export function unlockCity(state: GameState, slug: string): GameState {
  if (slug === '' || state.unlocked.includes(slug)) return state;
  return { ...state, unlocked: [...state.unlocked, slug] };
}

/** 记下当天成绩，只保留最好的；`streak` 是本次的连对数 */
export function recordDaily(state: GameState, dayKey: string, correct: number, streak: number): GameState {
  const previous = state.daily[dayKey] ?? 0;
  return {
    ...state,
    daily: { ...state.daily, [dayKey]: Math.max(previous, correct) },
    bestStreak: Math.max(state.bestStreak, streak),
  };
}

/** 客户端用的「今天」（按本地日历日，不按 UTC） */
export function todayKey(now: number = Date.now()): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 距离下一天的毫秒数——「明天再来」的倒计时用 */
export function msUntilTomorrow(now: number = Date.now()): number {
  const d = new Date(now);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next.getTime() - now);
}

/** 只读当前存档；隐私模式或坏值都返回 null，由调用方决定要不要继续。 */
export function readInStorage(): GameState | null {
  try {
    return parseState(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** 首页/城市索引这种「顺手记一笔」的场景：读、改、写，失败一律吞掉 */
export function unlockInStorage(slug: string): GameState | null {
  try {
    const before = parseState(localStorage.getItem(STORAGE_KEY));
    const after = unlockCity(before, slug);
    if (after !== before) localStorage.setItem(STORAGE_KEY, serializeState(after));
    return after;
  } catch {
    return null;
  }
}

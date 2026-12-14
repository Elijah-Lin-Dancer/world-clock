/**
 * 城市护照的纯数据层：合并、导入、导出都在这里，零 DOM。
 *
 * 护照不是第二个账号系统。它只认 `world-clock.game.v1` 这一份 localStorage，
 * 导出文件也只是给「换手机 / 清缓存」留一条退路，不上传、不联网。
 */
import { MAX_UNLOCKED, parseState, serializeState, type GameState } from './game-storage';

export const PASSPORT_VERSION = 1;
export const PASSPORT_APP = 'world-clock';

export interface PassportCity {
  readonly slug: string;
  readonly city: string;
  readonly country: string;
  /** 城市所在时区的大洲码（`AS`/`EU`/...）；构建期由 zoneById 注入 */
  readonly continent?: string;
}

export interface PassportExport {
  readonly version: typeof PASSPORT_VERSION;
  readonly app: typeof PASSPORT_APP;
  readonly exportedAt: string;
  readonly state: GameState;
}

/** 去掉重复 slug，保留第一次出现的顺序（也就是解锁顺序）。 */
export function uniqueUnlocked(state: GameState): string[] {
  return [...new Set(state.unlocked)];
}

/** 合并两份进度：城市取并集，每日成绩取较优，最高连对取较大。 */
export function mergeStates(a: GameState, b: GameState): GameState {
  const daily: Record<string, number> = { ...a.daily };
  for (const [key, value] of Object.entries(b.daily)) {
    daily[key] = Math.max(daily[key] ?? 0, value);
  }
  return {
    unlocked: [...new Set([...a.unlocked, ...b.unlocked])].slice(0, MAX_UNLOCKED),
    daily,
    bestStreak: Math.max(a.bestStreak, b.bestStreak),
  };
}

export function passportFileName(date: string): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'today';
  return `world-clock-passport-${safe}.json`;
}

/** 导出成可读 JSON；`serializeState` 负责去重与上限，别在这里另写一份规则。 */
export function serializePassportExport(state: GameState, exportedAt: string): string {
  const clean = JSON.parse(serializeState(state)) as GameState;
  const payload: PassportExport = {
    version: PASSPORT_VERSION,
    app: PASSPORT_APP,
    exportedAt,
    state: clean,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 解析备份。返回 null 表示「这不是我们的文件」，而不是「空护照」——
 * 两者必须分开，否则用户导入一个坏文件会以为自己的印章被清空了。
 */
export function parsePassportExport(raw: string): GameState | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  if (record.version !== PASSPORT_VERSION) return null;
  if (typeof record.state !== 'object' || record.state === null) return null;
  const state = record.state as Record<string, unknown>;
  if (!Array.isArray(state.unlocked)) return null;
  return parseState(JSON.stringify(state));
}

/** 只统计当前版本城市表里存在的 slug；旧存档里可能残留已改名城市。 */
export function knownStampCount(state: GameState, knownSlugs: ReadonlySet<string>): number {
  return uniqueUnlocked(state).filter((slug) => knownSlugs.has(slug)).length;
}

/** 护照页两组成就进度：城市数 + 去重后的大洲数。 */
export interface PassportProgress {
  readonly cities: number;
  readonly continents: number;
}

export function passportProgress(
  slugs: readonly string[],
  continentOf: (slug: string) => string | undefined,
): PassportProgress {
  const continents = new Set<string>();
  for (const slug of slugs) {
    const code = continentOf(slug);
    if (code) continents.add(code);
  }
  return { cities: slugs.length, continents: continents.size };
}

/** 徽章是否达成；`target <= 0` 一律视为未达成，避免脏数据误点亮。 */
export function achievementEarned(
  kind: 'count' | 'continents',
  target: number,
  progress: PassportProgress,
): boolean {
  if (!Number.isFinite(target) || target <= 0) return false;
  const current = kind === 'continents' ? progress.continents : progress.cities;
  return current >= target;
}

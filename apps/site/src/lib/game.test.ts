import { describe, expect, it } from 'vitest';
import { zonedAt } from '@world-clock/tz-core';
import {
  EMPTY_STATE,
  dailyChallenges,
  difficultyLevel,
  explain,
  hashSeed,
  msUntilTomorrow,
  parseState,
  recordDaily,
  seededRandom,
  serializeState,
  todayKey,
  unlockCity,
} from './game';

const DAY = '2026-12-09';

/** 把 HH:mm 换成分钟，方便断言「差多少」 */
const minutes = (hm: string): number => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));

describe('每日题目：确定性', () => {
  it('同一天同语言，两次生成完全一样（刷新不能换题）', () => {
    expect(dailyChallenges(DAY, 'zh')).toEqual(dailyChallenges(DAY, 'zh'));
  });

  it('不同日期出的不是同一套题', () => {
    const a = dailyChallenges(DAY, 'zh').map((q) => `${q.askZone}>${q.answerZone}`);
    const b = dailyChallenges('2026-12-10', 'zh').map((q) => `${q.askZone}>${q.answerZone}`);
    expect(a).not.toEqual(b);
  });

  it('中英文的出题组合一致（只换显示语言，不换题）', () => {
    const zh = dailyChallenges(DAY, 'zh').map((q) => `${q.askZone}>${q.answerZone}`);
    const en = dailyChallenges(DAY, 'en').map((q) => `${q.askZone}>${q.answerZone}`);
    expect(zh).toEqual(en);
  });

  it('默认 5 题，题面城市不重复', () => {
    const qs = dailyChallenges(DAY, 'zh');
    expect(qs).toHaveLength(5);
    const pairs = qs.map((q) => [q.askZone, q.answerZone].sort().join('|'));
    expect(new Set(pairs).size).toBe(5);
  });

  it('每题带城市 slug，护照盖章不靠重名城市名', () => {
    for (const q of dailyChallenges(DAY, 'zh')) {
      expect(q.askSlug).toMatch(/^[a-z0-9-]+$/);
      expect(q.answerSlug).toMatch(/^[a-z0-9-]+$/);
      expect(q.askSlug).not.toBe(q.answerSlug);
    }
  });
});

describe('每日题目：答案必须对', () => {
  it('正确选项就是那两个城市此刻的真实钟面', () => {
    for (const q of dailyChallenges(DAY, 'zh')) {
      const real = zonedAt(q.answerZone, q.at as never).local;
      const expected = `${String(real.hour).padStart(2, '0')}:${String(real.minute).padStart(2, '0')}`;
      expect(q.options[q.answerIndex]).toBe(expected);
    }
  });

  it('出题时刻是该城市当地 09:00', () => {
    for (const q of dailyChallenges(DAY, 'zh')) {
      expect(zonedAt(q.askZone, q.at as never).local.hour).toBe(9);
      expect(zonedAt(q.askZone, q.at as never).local.minute).toBe(0);
    }
  });

  it('四个选项互不相同', () => {
    for (const q of dailyChallenges(DAY, 'zh')) {
      expect(new Set(q.options).size).toBe(4);
    }
  });

  it('干扰项离正确答案至少 1 小时（否则选项等于没区分度）', () => {
    for (const q of dailyChallenges(DAY, 'zh')) {
      const right = minutes(q.options[q.answerIndex]!);
      for (const [i, option] of q.options.entries()) {
        if (i === q.answerIndex) continue;
        const gap = Math.abs(minutes(option) - right);
        const circular = Math.min(gap, 1440 - gap);
        expect(circular).toBeGreaterThanOrEqual(60);
      }
    }
  });

  it('两地时差始终落在 1–12 小时', () => {
    for (const q of dailyChallenges(DAY, 'zh')) {
      const { diffMinutes } = explain(q);
      expect(Math.abs(diffMinutes)).toBeGreaterThanOrEqual(60);
      expect(Math.abs(diffMinutes)).toBeLessThanOrEqual(720);
    }
  });

  it('一年里每一天都能出满 5 题（不会因为时差过滤而凑不够）', () => {
    for (let month = 1; month <= 12; month += 1) {
      for (const day of ['03', '15', '28']) {
        const key = `2026-${String(month).padStart(2, '0')}-${day}`;
        expect(dailyChallenges(key, 'zh')).toHaveLength(5);
      }
    }
  });
});

describe('随机数', () => {
  it('同种子同序列，且落在 [0,1)', () => {
    const a = seededRandom(hashSeed('x'));
    const b = seededRandom(hashSeed('x'));
    for (let i = 0; i < 20; i += 1) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('进度：损坏的存档也不能白屏', () => {
  it('空串 / 非 JSON / 数组 / null 都退回空状态', () => {
    for (const raw of [null, '', '{', '[]', 'null', '42', '"x"']) {
      expect(parseState(raw)).toEqual(EMPTY_STATE);
    }
  });

  it('字段类型不对时逐项丢弃，不整份作废', () => {
    const state = parseState(
      JSON.stringify({ unlocked: ['tokyo', 3, null, 'berlin'], daily: { '2026-12-09': 4, bad: 2, '2026-12-08': -1 }, bestStreak: 3.7 }),
    );
    expect(state.unlocked).toEqual(['tokyo', 'berlin']);
    expect(state.daily['2026-12-09']).toBe(4);
    expect(state.daily.bad).toBeUndefined();
    expect(state.daily['2026-12-08']).toBeUndefined();
    expect(state.bestStreak).toBe(3);
  });

  it('序列化后能读回来（round-trip）', () => {
    const base = recordDaily(unlockCity(EMPTY_STATE, 'tokyo'), DAY, 3, 2);
    expect(parseState(serializeState(base))).toEqual(base);
  });

  it('全部 921 座城都存得下，护照不会停在 500/921', () => {
    const slugs = Array.from({ length: 921 }, (_, i) => `city-${i}`);
    const state = { ...EMPTY_STATE, unlocked: slugs };
    expect(parseState(serializeState(state)).unlocked).toHaveLength(921);
  });
});

describe('进度：解锁与成绩', () => {
  it('解锁是幂等的', () => {
    const once = unlockCity(EMPTY_STATE, 'tokyo');
    expect(unlockCity(once, 'tokyo')).toBe(once);
    expect(once.unlocked).toEqual(['tokyo']);
  });

  it('空 slug 不解锁', () => {
    expect(unlockCity(EMPTY_STATE, '')).toBe(EMPTY_STATE);
  });

  it('当天的成绩只留最好的一次，bestStreak 取历史最高', () => {
    let state = recordDaily(EMPTY_STATE, DAY, 3, 2);
    state = recordDaily(state, DAY, 2, 1);
    state = recordDaily(state, DAY, 5, 4);
    expect(state.daily[DAY]).toBe(5);
    expect(state.bestStreak).toBe(4);
  });

  it('昨天与今天是两条记录', () => {
    const state = recordDaily(recordDaily(EMPTY_STATE, '2026-12-08', 4, 3), DAY, 1, 0);
    expect(Object.keys(state.daily).sort()).toEqual(['2026-12-08', '2026-12-09']);
  });
});

describe('日期辅助', () => {
  it('todayKey 用本地日历日', () => {
    expect(todayKey(new Date(2026, 11, 9, 23, 59).getTime())).toBe('2026-12-09');
    expect(todayKey(new Date(2027, 0, 1, 0, 0).getTime())).toBe('2027-01-01');
  });

  it('msUntilTomorrow 落在 (0, 24h]', () => {
    const ms = msUntilTomorrow(new Date(2026, 11, 9, 23, 0).getTime());
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(86_400_000);
    expect(ms).toBe(3_600_000);
  });
});

describe('difficultyLevel：难度分级规则（S4 扩展）', () => {
  it('整小时且 <5h = 1', () => {
    expect(difficultyLevel(60, false)).toBe(1);
    expect(difficultyLevel(240, false)).toBe(1);
  });

  it('恰好 5h、半小时/45 分钟偏移、5–9h = 2', () => {
    expect(difficultyLevel(300, false)).toBe(2);
    expect(difficultyLevel(330, false)).toBe(2); // 印度 +5:30
    expect(difficultyLevel(45, false)).toBe(2);
    expect(difficultyLevel(480, false)).toBe(2);
  });

  it('≥9h 或跨日 = 3', () => {
    expect(difficultyLevel(540, false)).toBe(3);
    expect(difficultyLevel(720, false)).toBe(3);
    expect(difficultyLevel(120, true)).toBe(3);
    expect(difficultyLevel(45, true)).toBe(3);
  });
});

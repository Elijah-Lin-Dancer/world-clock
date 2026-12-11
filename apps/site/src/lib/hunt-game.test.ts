import { describe, expect, it } from 'vitest';
import { listCities, nowInstant, zonedAt } from '@world-clock/tz-core';
import {
  HUNT_LIVES,
  HUNT_OPTIONS,
  HUNT_ROUNDS,
  judge,
  makeQuestion,
  scoreOf,
  type Rng,
} from './hunt-game';

/** 固定序列的伪随机：出题可复现 */
function seqRng(values: number[]): Rng {
  let i = 0;
  return () => values[i++ % values.length]!;
}

const now = nowInstant();
const pool = listCities({ locale: 'zh' }).filter((c) => c.featured);

describe('hunt-game', () => {
  it('出题：结构有效，答案确实是目标小时', () => {
    const q = makeQuestion(now, pool, seqRng([0.3, 0.8, 0.1, 0.5, 0.9, 0.2]));
    expect(q).not.toBeNull();
    expect(q!.options).toHaveLength(HUNT_OPTIONS);
    const answers = q!.options.filter((o) => o.isAnswer);
    expect(answers.length).toBeGreaterThanOrEqual(1);
    for (const a of answers) {
      expect(zonedAt(a.zone, now).local.hour).toBe(q!.targetHour);
    }
    expect(q!.options.filter((o) => !o.isAnswer).length).toBe(HUNT_OPTIONS - answers.length);
  });

  it('干扰城市不是答案', () => {
    for (let i = 0; i < 10; i += 1) {
      const q = makeQuestion(now, pool, seqRng([0.11 * i + 0.05, 0.42, 0.77, 0.63]));
      if (!q) continue;
      for (const o of q.options.filter((x) => !x.isAnswer)) {
        expect(zonedAt(o.zone, now).local.hour).not.toBe(q.targetHour);
      }
    }
  });

  it('judge：答对/答错/未知 slug', () => {
    const q = makeQuestion(now, pool, seqRng([0.35, 0.61, 0.19, 0.83]));
    expect(q).not.toBeNull();
    const answer = q!.options.find((o) => o.isAnswer)!;
    const wrong = q!.options.find((o) => !o.isAnswer)!;
    expect(judge(q!, answer.slug, now).correct).toBe(true);
    expect(judge(q!, wrong.slug, now).correct).toBe(false);
    expect(judge(q!, 'not-a-city', now).pickedHour).toBeNull();
  });

  it('候选池太小 → 出不了题（返回 null 而不是无解题）', () => {
    expect(makeQuestion(now, pool.slice(0, 3))).toBeNull();
  });

  it('计分：基础分 + 连击加成', () => {
    expect(scoreOf(0)).toBe(10);
    expect(scoreOf(1)).toBe(15);
    expect(scoreOf(4)).toBe(30);
  });

  it('常量：一轮 5 题、3 条命', () => {
    expect(HUNT_ROUNDS).toBe(5);
    expect(HUNT_LIVES).toBe(3);
  });
});

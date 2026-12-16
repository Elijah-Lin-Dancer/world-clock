import { describe, expect, it } from 'vitest';
import { labQuestions } from './play-lab';

describe('PlayLab 题库', () => {
  it('晨昏追逐：5 题，答案都在选项内，解释带太阳高度角', () => {
    const qs = labQuestions('twilight', 'zh', 'x');
    expect(qs).toHaveLength(5);
    for (const q of qs) {
      expect(q.options.length).toBe(3);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.answer).toBeLessThan(q.options.length);
      expect(q.explain).toContain('°');
    }
  });

  it('时区裂缝：春季前跳/秋季回拨分别命中 gap/ambiguous', () => {
    const qs = labQuestions('rift', 'zh', 'x');
    expect(qs).toHaveLength(5);
    // 纽约 2026-03-08 02:30 不存在；2026-11-01 01:30 出现两次
    expect(qs[0]!.answer).toBe(0);
    expect(qs[1]!.answer).toBe(2);
    expect(qs[2]!.answer).toBe(0);
    expect(qs[3]!.answer).toBe(2);
  });

  it('双人航次：同一 seed 稳定，3 题 4 个选项', () => {
    const a = labQuestions('voyage', 'en', '2026-12-15');
    const b = labQuestions('voyage', 'en', '2026-12-15');
    expect(a).toHaveLength(3);
    expect(a.map((q) => q.prompt)).toEqual(b.map((q) => q.prompt));
    for (const q of a) {
      expect(q.options).toHaveLength(4);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.answer).toBeLessThan(4);
    }
  });
});

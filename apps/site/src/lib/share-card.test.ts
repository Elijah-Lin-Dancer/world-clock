import { describe, expect, it } from 'vitest';
import { buildShareCardModel, shareCardFileName, SHARE_CARD_SIZE } from './share-card';

describe('share-card model', () => {
  it('clamps score and best streak into a safe card', () => {
    const model = buildShareCardModel({
      lang: 'en',
      date: '2026-12-13',
      score: 99,
      total: 5,
      bestStreak: -2,
      url: 'https://world-clock.linyvlin718.workers.dev/play/',
    });
    expect(model.score).toBe(5);
    expect(model.total).toBe(5);
    expect(model.bestStreak).toBe(0);
    expect(model.title).toBe('Daily Challenge');
    expect(model.footer).toBe('world-clock.linyvlin718.workers.dev/play');
    expect(model.filename).toBe('world-clock-daily-2026-12-13.png');
  });

  it('uses Chinese copy and a safe filename fallback', () => {
    const model = buildShareCardModel({
      lang: 'zh',
      date: 'not-a-date',
      score: 3,
      total: 5,
      bestStreak: 4,
      url: 'https://world-clock.linyvlin718.workers.dev/zh/play/',
    });
    expect(model.title).toBe('每日挑战');
    expect(model.bestLabel).toBe('最佳连对 4 题');
    expect(model.filename).toBe('world-clock-daily-today.png');
    expect(shareCardFileName('2026-12-13')).toBe('world-clock-daily-2026-12-13.png');
    expect(SHARE_CARD_SIZE).toEqual({ width: 1200, height: 630 });
  });
});

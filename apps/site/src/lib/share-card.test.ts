import { describe, expect, it } from 'vitest';
import {
  buildPassportShareModel,
  buildShareCardModel,
  passportShareFileName,
  shareCardFileName,
  SHARE_CARD_SIZE,
} from './share-card';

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

describe('passport share-card model', () => {
  const badges = [
    { kind: 'count' as const, target: 1 },
    { kind: 'count' as const, target: 10 },
    { kind: 'count' as const, target: 50 },
    { kind: 'continents' as const, target: 5 },
    { kind: 'count' as const, target: 921 },
  ];

  it('clamps progress and recomputes earned badges from the current totals', () => {
    const model = buildPassportShareModel({
      lang: 'en',
      date: '2026-12-14',
      stamped: 999,
      total: 921,
      continents: 9,
      badges,
      url: 'https://world-clock.linyvlin718.workers.dev/play/passport/',
    });
    expect(model.stamped).toBe(921);
    expect(model.total).toBe(921);
    expect(model.continents).toBe(7);
    expect(model.earnedCount).toBe(5);
    expect(model.earnedLabel).toBe('5 / 5 earned');
    expect(model.title).toBe('City passport');
    expect(model.footer).toBe('world-clock.linyvlin718.workers.dev/play/passport');
    expect(model.filename).toBe('world-clock-passport-card-2026-12-14.png');
  });

  it('keeps locked badges locked and uses a safe Chinese filename fallback', () => {
    const model = buildPassportShareModel({
      lang: 'zh',
      date: 'not-a-date',
      stamped: 9,
      total: 921,
      continents: 3,
      badges,
      url: 'https://world-clock.linyvlin718.workers.dev/zh/play/passport/',
    });
    expect(model.stamped).toBe(9);
    expect(model.earnedCount).toBe(1);
    expect(model.badges.map((badge) => badge.earned)).toEqual([true, false, false, false, false]);
    expect(model.title).toBe('城市护照');
    expect(model.continentsLabel).toBe('3 个大洲');
    expect(model.filename).toBe('world-clock-passport-card-today.png');
    expect(passportShareFileName('2026-12-14')).toBe('world-clock-passport-card-2026-12-14.png');
  });

  it('rejects invalid badge targets and caps the badge row at eight', () => {
    const model = buildPassportShareModel({
      lang: 'en',
      date: '2026-12-14',
      stamped: 1,
      total: 921,
      continents: 1,
      badges: [
        ...badges,
        { kind: 'count', target: 0 },
        { kind: 'count', target: -2 },
        { kind: 'continents', target: 5 },
        { kind: 'count', target: 250 },
        { kind: 'count', target: 100 },
      ],
      url: 'not a url',
    });
    expect(model.badges).toHaveLength(8);
    expect(model.badges.every((badge) => badge.target > 0)).toBe(true);
    expect(model.footer).toBe('world-clock.linyvlin718.workers.dev/play/passport');
  });
});

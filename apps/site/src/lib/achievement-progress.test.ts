import { describe, expect, it } from 'vitest';
import { achievementKey } from './achievements';
import { achievementLabelKey, achievementSnapshot, badgeProgress } from './achievement-progress';

describe('achievement snapshot for tool pages', () => {
  it('counts cities and continents from the same slugs as the passport', () => {
    const continents = new Map([
      ['shanghai', 'AS'],
      ['london', 'EU'],
      ['new-york', 'NA'],
    ]);
    const snapshot = achievementSnapshot(921, [...continents.keys()], (slug) =>
      continents.get(slug),
    );
    expect(snapshot.progress).toEqual({ cities: 3, continents: 3 });
    expect(snapshot.badges.find((badge) => badge.target === 1)?.earned).toBe(true);
    expect(snapshot.badges.find((badge) => badge.target === 10)?.earned).toBe(false);
    expect(snapshot.badges.find((badge) => badge.kind === 'continents')?.earned).toBe(false);
  });

  it('does not count an unknown slug as a continent, but still counts the stamp', () => {
    const snapshot = achievementSnapshot(921, ['shanghai', 'unknown'], (slug) =>
      slug === 'shanghai' ? 'AS' : undefined,
    );
    expect(snapshot.progress).toEqual({ cities: 2, continents: 1 });
  });

  it('keeps the eight badges in the same order as the passport', () => {
    const snapshot = achievementSnapshot(921, [], () => undefined);
    expect(snapshot.badges.map(achievementKey)).toEqual([
      'count:1',
      'count:10',
      'count:50',
      'count:100',
      'count:250',
      'count:500',
      'continents:5',
      'count:921',
    ]);
  });
});

describe('achievement labels', () => {
  it('maps count and continent badges to the shared passport keys', () => {
    expect(achievementLabelKey({ kind: 'count', target: 1 }, 921)).toBe('passport.achFirst');
    expect(achievementLabelKey({ kind: 'count', target: 10 }, 921)).toBe('passport.ach10');
    expect(achievementLabelKey({ kind: 'continents', target: 5 }, 921)).toBe(
      'passport.achContinents',
    );
    expect(achievementLabelKey({ kind: 'count', target: 921 }, 921)).toBe('passport.achAll');
  });
});

describe('badgeProgress', () => {
  it('counts cities for count badges and continents for the continents badge', () => {
    const progress = { cities: 12, continents: 3 };
    expect(badgeProgress({ kind: 'count', target: 50 }, progress)).toEqual({
      current: 12,
      target: 50,
      gap: 38,
      ratio: 0.24,
    });
    expect(badgeProgress({ kind: 'continents', target: 5 }, progress)).toEqual({
      current: 3,
      target: 5,
      gap: 2,
      ratio: 0.6,
    });
  });

  it('caps the ratio at 1 and the gap at 0 once earned', () => {
    const view = badgeProgress({ kind: 'count', target: 10 }, { cities: 40, continents: 4 });
    expect(view.gap).toBe(0);
    expect(view.ratio).toBe(1);
    expect(view.current).toBe(40);
  });

  it('treats a missing target as zero progress instead of dividing by zero', () => {
    expect(badgeProgress({ kind: 'count', target: 0 }, { cities: 9, continents: 2 })).toEqual({
      current: 0,
      target: 0,
      gap: 0,
      ratio: 0,
    });
  });
});

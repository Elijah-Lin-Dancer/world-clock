import { describe, expect, it } from 'vitest';
import { achievementKey } from './achievements';
import { achievementLabelKey, achievementSnapshot } from './achievement-progress';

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

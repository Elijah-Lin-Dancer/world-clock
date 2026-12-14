import { describe, expect, it } from 'vitest';
import {
  achievementDefinitions,
  achievementKey,
  freshAchievements,
  parseAchievementSeen,
  serializeAchievementSeen,
} from './achievements';

describe('achievement definitions', () => {
  it('builds the eight passport badges in display order', () => {
    expect(achievementDefinitions(921).map(achievementKey)).toEqual([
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

  it('does not add a duplicate total badge when the total is already a threshold', () => {
    const keys = achievementDefinitions(500).map(achievementKey);
    expect(keys.filter((key) => key === 'count:500')).toHaveLength(1);
    expect(keys).toHaveLength(7);
  });
});

describe('fresh achievements', () => {
  it('returns only badges that were not earned before', () => {
    const before = [
      { kind: 'count' as const, target: 1, earned: true },
      { kind: 'count' as const, target: 10, earned: false },
    ];
    const after = [
      { kind: 'count' as const, target: 1, earned: true },
      { kind: 'count' as const, target: 10, earned: true },
      { kind: 'continents' as const, target: 5, earned: true },
    ];
    expect(freshAchievements(before, after).map(achievementKey)).toEqual([
      'count:10',
      'continents:5',
    ]);
  });

  it('returns nothing when no new badge was earned', () => {
    const before = [{ kind: 'count' as const, target: 10, earned: true }];
    const after = [{ kind: 'count' as const, target: 10, earned: true }];
    expect(freshAchievements(before, after)).toEqual([]);
  });
});

describe('seen achievement storage', () => {
  it('rejects corrupt values but keeps valid string entries', () => {
    expect(parseAchievementSeen(null)).toBeNull();
    expect(parseAchievementSeen('not json')).toBeNull();
    expect(parseAchievementSeen('{"a":1}')).toBeNull();
    expect(parseAchievementSeen('["count:1",3,"count:10"]')).toEqual(['count:1', 'count:10']);
  });

  it('serializes badge objects and raw keys into one deduped list', () => {
    const raw = serializeAchievementSeen([
      { kind: 'count', target: 1 },
      { kind: 'count', target: 1 },
      'count:10',
    ]);
    expect(JSON.parse(raw)).toEqual(['count:1', 'count:10']);
  });
});

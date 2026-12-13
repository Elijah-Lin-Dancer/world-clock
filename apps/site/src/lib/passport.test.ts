import { describe, expect, it } from 'vitest';
import type { GameState } from './game-storage';
import {
  knownStampCount,
  mergeStates,
  parsePassportExport,
  passportFileName,
  serializePassportExport,
  uniqueUnlocked,
} from './passport';

const base: GameState = {
  unlocked: ['shanghai', 'tokyo'],
  daily: { '2026-12-12': 3 },
  bestStreak: 4,
};

describe('passport data', () => {
  it('dedupes unlock order', () => {
    expect(uniqueUnlocked({ ...base, unlocked: ['a', 'b', 'a'] })).toEqual(['a', 'b']);
  });

  it('merges city unions and keeps the better daily/streak values', () => {
    const other: GameState = {
      unlocked: ['tokyo', 'london'],
      daily: { '2026-12-12': 5, '2026-12-13': 2 },
      bestStreak: 7,
    };
    expect(mergeStates(base, other)).toEqual({
      unlocked: ['shanghai', 'tokyo', 'london'],
      daily: { '2026-12-12': 5, '2026-12-13': 2 },
      bestStreak: 7,
    });
  });

  it('round-trips an export and rejects unrelated JSON', () => {
    const raw = serializePassportExport(base, '2026-12-13T00:00:00.000Z');
    expect(parsePassportExport(raw)).toEqual(base);
    expect(parsePassportExport('{"hello":"world"}')).toBeNull();
    expect(parsePassportExport('not json')).toBeNull();
    expect(parsePassportExport('{"version":1,"state":{}}')).toBeNull();
  });

  it('counts only known slugs and names the backup safely', () => {
    expect(knownStampCount(base, new Set(['shanghai', 'london']))).toBe(1);
    expect(passportFileName('2026-12-13')).toBe('world-clock-passport-2026-12-13.json');
    expect(passportFileName('bad')).toBe('world-clock-passport-today.json');
  });
});

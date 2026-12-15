import { describe, expect, it } from 'vitest';
import {
  MAX_RECENT_CITIES,
  RECENT_LIMIT,
  clearRecent,
  parseRecent,
  recentLabel,
  rememberRecent,
  serializeRecent,
} from './meeting-recent';

const pair = (a: string, b: string) => [a, b];

describe('meeting recent cities', () => {
  it('reads empty and malformed storage as no history', () => {
    expect(parseRecent(null)).toEqual([]);
    expect(parseRecent('')).toEqual([]);
    expect(parseRecent('{broken')).toEqual([]);
    expect(parseRecent('{}')).toEqual([]);
    expect(parseRecent('[null,1,"x"]')).toEqual([]);
  });

  it('drops incomplete, oversized and malformed combinations', () => {
    expect(parseRecent(JSON.stringify([
      { values: ['Asia/Shanghai'], usedAt: 1 },
      { values: pair('Asia/Shanghai', 'Europe/London'), usedAt: 2 },
      { values: ['<script>', 'Europe/London'], usedAt: 3 },
      { values: Array(MAX_RECENT_CITIES + 1).fill('Asia/Shanghai'), usedAt: 4 },
      { values: 'Asia/Shanghai,Europe/London', usedAt: 5 },
    ]))).toEqual([{ values: pair('Asia/Shanghai', 'Europe/London'), usedAt: 2 }]);
  });

  it('deduplicates stored combinations and caps the list', () => {
    const raw = JSON.stringify([
      ...Array.from({ length: 6 }, (_, i) => ({ values: [`Zone/${i}`, `Other/${i}`], usedAt: i })),
      { values: ['Zone/0', 'Other/0'], usedAt: 99 },
    ]);
    const parsed = parseRecent(raw);
    expect(parsed).toHaveLength(RECENT_LIMIT);
    expect(parsed[0]?.values).toEqual(['Zone/0', 'Other/0']);
  });

  it('moves a reused combination to the front without duplicating it', () => {
    const first = rememberRecent([], pair('~shanghai', '~london'), 100);
    const second = rememberRecent(first, pair('~dubai', '~london'), 200);
    const third = rememberRecent(second, pair('~shanghai', '~london'), 300);
    expect(third.map((entry) => entry.values)).toEqual([
      pair('~shanghai', '~london'),
      pair('~dubai', '~london'),
    ]);
    expect(third[0]?.usedAt).toBe(300);
    expect(second[0]?.values).toEqual(pair('~dubai', '~london'));
  });

  it('keeps only the four most recent combinations', () => {
    let entries: ReturnType<typeof rememberRecent> = [];
    for (let i = 0; i < 7; i += 1) entries = rememberRecent(entries, [`Zone/${i}`, `Other/${i}`], i);
    expect(entries).toHaveLength(4);
    expect(entries[0]?.values).toEqual(['Zone/6', 'Other/6']);
    expect(entries.at(-1)?.values).toEqual(['Zone/3', 'Other/3']);
  });

  it('does not remember fewer than two cities or invalid values', () => {
    const before = rememberRecent([], pair('~shanghai', '~london'), 1);
    expect(rememberRecent(before, ['~shanghai'], 2)).toEqual(before);
    expect(rememberRecent(before, ['~shanghai', 'bad value'], 2)).toEqual(before);
  });

  it('copies values instead of retaining a mutable caller array', () => {
    const values = pair('~shanghai', '~london');
    const entries = rememberRecent([], values, 1);
    values[0] = '~beijing';
    expect(entries[0]?.values).toEqual(pair('~shanghai', '~london'));
  });

  it('round-trips through serialization', () => {
    const entries = rememberRecent([], ['~shanghai', '~london', '~dubai'], 42);
    expect(parseRecent(serializeRecent(entries))).toEqual(entries);
  });

  it('labels pairs and larger groups without hiding participants', () => {
    expect(recentLabel(['Shanghai', 'London'])).toBe('Shanghai ↔ London');
    expect(recentLabel(['上海', '新加坡', '迪拜'])).toBe('上海 · 新加坡 · 迪拜');
  });

  it('clearRecent tolerates unavailable storage', () => {
    expect(clearRecent()).toEqual([]);
  });
});

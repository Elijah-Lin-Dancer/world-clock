import { describe, expect, it } from 'vitest';
import { cityMetaBySlug } from '@world-clock/tz-core/all-cities';
import { CITY_GUIDES, fixedHolidays, guidePitfalls, hubWindows, offsetPeriods } from './city-guides';

describe('city guides', () => {
  it('has 30 unique guides', () => {
    expect(CITY_GUIDES).toHaveLength(30);
    expect(new Set(CITY_GUIDES.map((g) => g.slug)).size).toBe(30);
  });

  it('every guide resolves its city and three hubs', () => {
    for (const guide of CITY_GUIDES) {
      expect(cityMetaBySlug(guide.slug), guide.slug).toBeDefined();
      expect(guide.hubs, guide.slug).toHaveLength(3);
      for (const hub of guide.hubs) expect(cityMetaBySlug(hub), `${guide.slug} → ${hub}`).toBeDefined();
    }
  });

  it('computes an offset period through 2026', () => {
    for (const guide of CITY_GUIDES) {
      const periods = offsetPeriods(guide.zone);
      expect(periods.at(-1)?.to, guide.slug).toBe(2026);
    }
  });

  it('has fixed holidays for every covered country', () => {
    for (const guide of CITY_GUIDES) {
      expect(fixedHolidays(guide.zone, 'en').length, guide.slug).toBeGreaterThan(0);
    }
  });

  it('returns three hub rows and 3–5 pitfalls in both languages', () => {
    for (const guide of CITY_GUIDES) {
      expect(hubWindows(guide, '2027-01-15', 'en'), guide.slug).toHaveLength(3);
      for (const lang of ['en', 'zh'] as const) {
        const pitfalls = guidePitfalls(guide, lang);
        expect(pitfalls.length, `${guide.slug}:${lang}`).toBeGreaterThanOrEqual(3);
        expect(pitfalls.length, `${guide.slug}:${lang}`).toBeLessThanOrEqual(5);
      }
    }
  });
});

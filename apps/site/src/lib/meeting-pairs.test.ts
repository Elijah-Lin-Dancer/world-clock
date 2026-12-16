import { describe, expect, it } from 'vitest';
import { findOverlap } from '@world-clock/tz-core';
import { cityMetaBySlug } from '@world-clock/tz-core/all-cities';
import { MEETING_PAIRS, hoursText, pairGaps, pairHref, pairMeta, pairZones } from './meeting-pairs';

const WORK = { startMinute: 9 * 60, endMinute: 18 * 60 };

describe('meeting pairs', () => {
  it('has 100 curated pairs with unique slugs', () => {
    expect(MEETING_PAIRS).toHaveLength(100);
    expect(new Set(MEETING_PAIRS.map((p) => p.slug)).size).toBe(MEETING_PAIRS.length);
  });

  it('slug is the two city slugs joined, in anchor order', () => {
    for (const pair of MEETING_PAIRS) {
      expect(pair.slug).toBe(`${pair.a}-${pair.b}`);
    }
  });

  it('every city resolves in both locales and matches the generator names', () => {
    for (const pair of MEETING_PAIRS) {
      expect(pairMeta(pair, 'en')).toEqual(pair.names.en);
      expect(pairMeta(pair, 'zh')).toEqual(pair.names.zh);
      for (const slug of [pair.a, pair.b]) {
        expect(cityMetaBySlug(slug, { locale: 'en' })).toBeDefined();
        expect(cityMetaBySlug(slug, { locale: 'zh' })).toBeDefined();
      }
    }
  });

  it('pairs two different zones', () => {
    for (const pair of MEETING_PAIRS) {
      const [a, b] = pairZones(pair);
      expect(a).not.toBe(b);
    }
  });

  it('keeps at least one hour of overlap in January and July', () => {
    for (const pair of MEETING_PAIRS) {
      const [a, b] = pairZones(pair);
      for (const date of ['2026-01-15', '2026-07-15']) {
        const slots = findOverlap({ zones: [a, b], date, anchorZone: a, work: WORK });
        const best = Math.max(0, ...slots.map((s) => s.minutes));
        expect(best, `${pair.slug} on ${date}`).toBeGreaterThanOrEqual(60);
      }
      expect(pairGaps(pair).january).toBeGreaterThan(0);
      expect(pairGaps(pair).july).toBeGreaterThan(0);
    }
  });

  it('formats half-hour gaps without trailing zeros', () => {
    expect(hoursText(8)).toBe('8');
    expect(hoursText(5.5)).toBe('5.5');
  });

  it('builds localized hrefs', () => {
    const pair = MEETING_PAIRS[0]!;
    expect(pairHref(pair, 'en')).toBe(`/meeting/${pair.slug}/`);
    expect(pairHref(pair, 'zh')).toBe(`/zh/meeting/${pair.slug}/`);
  });
});

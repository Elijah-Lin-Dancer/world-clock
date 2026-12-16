import { describe, expect, it } from 'vitest';
import {
  buildConstellations,
  createStars,
  detectStarfieldTier,
  seededRandom,
} from './starfield-canvas';

describe('starfield-canvas', () => {
  it('reduced motion 直接进入静态档', () => {
    expect(detectStarfieldTier({ reducedMotion: true, cpu: 8, memory: 8 })).toBe('reduced');
  });

  it('按 CPU、内存与触屏信号分档', () => {
    expect(detectStarfieldTier({ cpu: 2, memory: 8, viewportArea: 1_000_000 })).toBe('low');
    expect(detectStarfieldTier({ cpu: 8, memory: 1, viewportArea: 1_000_000 })).toBe('low');
    expect(detectStarfieldTier({ coarsePointer: true, cpu: 8, memory: 8, viewportArea: 1_000_000 })).toBe('medium');
    expect(detectStarfieldTier({ cpu: 8, memory: 8, viewportArea: 1_000_000 })).toBe('high');
  });

  it('同一种子生成可复现的星点，且坐标落在视口内', () => {
    const first = createStars(342, seededRandom(20261216));
    const second = createStars(342, seededRandom(20261216));
    expect(first).toEqual(second);
    expect(first).toHaveLength(342);

    for (const star of first) {
      expect(star.x).toBeGreaterThan(0);
      expect(star.x).toBeLessThan(1);
      expect(star.y).toBeGreaterThan(0);
      expect(star.y).toBeLessThan(1);
      expect(star.radius).toBeGreaterThan(0);
      expect(star.baseAlpha).toBeGreaterThan(0);
      expect([0.35, 0.65, 1]).toContain(star.depth);
    }
  });

  it('连线只连接邻近中近景星，端点合法且不重复', () => {
    const stars = createStars(220, seededRandom(4242));
    const segments = buildConstellations(stars, 80, 1.8);
    expect(segments.length).toBeLessThanOrEqual(80);

    const keys = new Set<string>();
    for (const segment of segments) {
      expect(segment.a).toBeGreaterThanOrEqual(0);
      expect(segment.b).toBeLessThan(stars.length);
      expect(segment.a).not.toBe(segment.b);
      expect(stars[segment.a].depth).toBeGreaterThanOrEqual(0.65);
      expect(stars[segment.b].depth).toBeGreaterThanOrEqual(0.65);
      const key = [Math.min(segment.a, segment.b), Math.max(segment.a, segment.b)].join('-');
      expect(keys.has(key)).toBe(false);
      keys.add(key);
    }
  });
});

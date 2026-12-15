import { describe, expect, it } from 'vitest';
import { bandY, seededRandom, starPoints, starShadows, STAR_LAYERS } from './starfield';

describe('starfield', () => {
  it('同一 seed 给出同一串随机数，且落在 [0,1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    for (let i = 0; i < 20; i += 1) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('不同 seed 的序列不同', () => {
    const a = seededRandom(42);
    const b = seededRandom(43);
    expect(a()).not.toBe(b());
  });

  it('星带从左下升到右上，避开左上标题', () => {
    expect(bandY(0)).toBeGreaterThan(0.6);
    expect(bandY(1)).toBeLessThan(0.2);
    expect(bandY(0)).toBeGreaterThan(bandY(1));
  });

  it('星点坐标在视口内，且生成可复现', () => {
    const first = starPoints(STAR_LAYERS.mid);
    const second = starPoints(STAR_LAYERS.mid);
    expect(first).toEqual(second);
    expect(first).toHaveLength(STAR_LAYERS.mid.count);
    for (const point of first) {
      expect(point.x).toBeGreaterThan(0);
      expect(point.x).toBeLessThan(100);
      expect(point.y).toBeGreaterThan(0);
      expect(point.y).toBeLessThan(100);
      expect(point.alpha).toBeGreaterThan(0);
      expect(point.alpha).toBeLessThanOrEqual(1);
      expect(point.size).toBeGreaterThan(0);
    }
  });

  it('band=1 时星点确实向星带中线聚集', () => {
    const points = starPoints({ ...STAR_LAYERS.mid, band: 1 });
    const meanDistance =
      points.reduce((sum, p) => sum + Math.abs(p.y / 100 - bandY(p.x / 100)), 0) / points.length;
    expect(meanDistance).toBeLessThan(0.07);
  });

  it('box-shadow 字符串数量正确且不含 NaN', () => {
    const shadows = starShadows(STAR_LAYERS.near);
    expect(shadows).not.toContain('NaN');
    expect((shadows.match(/vw /g) ?? [])).toHaveLength(STAR_LAYERS.near.count);
    expect(shadows.startsWith(',')).toBe(false);
  });

  it('三层总数符合预期', () => {
    const total = STAR_LAYERS.far.count + STAR_LAYERS.mid.count + STAR_LAYERS.near.count;
    expect(total).toBe(342);
  });
});
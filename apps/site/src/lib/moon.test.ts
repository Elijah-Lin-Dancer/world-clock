import { describe, expect, it } from 'vitest';
import {
  fitOrbitPx,
  moonFrame,
  moonLight,
  MOON_FIXED_PHASE,
  MOON_INCLINATION_DEG,
  MOON_RATIO,
} from './moon';

const anchor = { cx: 500, cy: 400, earthRadius: 360 };
const verticalRatio = Math.sin((MOON_INCLINATION_DEG * Math.PI) / 180);
const orbit = fitOrbitPx(anchor.earthRadius, 900);

describe('moon', () => {
  it('宽屏时轨道取 1.62R', () => {
    expect(orbit).toBeCloseTo(anchor.earthRadius * 1.62, 5);
  });

  it('窄屏收轨后仍不够 1.16R 时返回 0', () => {
    expect(fitOrbitPx(360, 420)).toBe(0);
    expect(fitOrbitPx(360, 450)).toBeGreaterThan(0);
  });

  it('月面小于 16px 时直接不画', () => {
    expect(fitOrbitPx(60, 400)).toBe(0);
    expect(fitOrbitPx(128, 400)).toBe(0);
    expect(fitOrbitPx(130, 400)).toBeGreaterThan(0);
  });

  it('相位 0 在地球右侧圆盘外，走下层', () => {
    const frame = moonFrame(anchor, { orbitPx: orbit, verticalRatio, phase: 0 });
    expect(frame.x).toBeCloseTo(500 + orbit, 5);
    expect(frame.y).toBeCloseTo(400, 5);
    expect(frame.backOpacity).toBe(1);
    expect(frame.frontOpacity).toBe(0);
  });

  it('相位 π/2 在地球背后，圆盘内完全不可见', () => {
    const frame = moonFrame(anchor, { orbitPx: orbit, verticalRatio, phase: Math.PI / 2 });
    expect(frame.x).toBeCloseTo(500, 5);
    expect(frame.y).toBeGreaterThan(400);
    expect(frame.backOpacity).toBe(0);
    expect(frame.frontOpacity).toBe(0);
  });

  it('相位 3π/2 在地球前方，圆盘内可见', () => {
    const frame = moonFrame(anchor, { orbitPx: orbit, verticalRatio, phase: (Math.PI * 3) / 2 });
    expect(frame.x).toBeCloseTo(500, 5);
    expect(frame.y).toBeLessThan(400);
    expect(frame.backOpacity).toBe(0);
    expect(frame.frontOpacity).toBe(1);
  });

  it('相位 π 在地球左侧圆盘外，走下层', () => {
    const frame = moonFrame(anchor, { orbitPx: orbit, verticalRatio, phase: Math.PI });
    expect(frame.x).toBeCloseTo(500 - orbit, 5);
    expect(frame.backOpacity).toBe(1);
    expect(frame.frontOpacity).toBe(0);
  });

  it('月面直径按地球投影半径缩放', () => {
    const frame = moonFrame(anchor, { orbitPx: orbit, verticalRatio, phase: MOON_FIXED_PHASE });
    expect(frame.size).toBeCloseTo(anchor.earthRadius * MOON_RATIO * 2, 5);
  });

  it('太阳在上方时亮面朝上、渐变朝下', () => {
    const light = moonLight(0, -100);
    expect(light.gradientAngle).toBeCloseTo(180, 5);
    expect(light.lightY).toBeLessThan(50);
    expect(light.lightX).toBeCloseTo(50, 5);
  });

  it('太阳在左侧时亮面朝左', () => {
    const light = moonLight(-100, 0);
    expect(light.lightX).toBeLessThan(50);
    expect(light.lightY).toBeCloseTo(50, 5);
  });

  it('太阳在正中心时退回默认左上光', () => {
    expect(moonLight(0, 0)).toEqual({ gradientAngle: 135, lightX: 32, lightY: 28 });
  });
});
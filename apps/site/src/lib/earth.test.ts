/**
 * 2D 地球数学层测试。
 *
 * 用几何事实做期望值：正对相机的点在球心、背面的点不可见、太阳正下方的点光照为 1。
 * 与首页 WebGL 地球共用坐标约定，所以这些值也是那颗地球的正确值。
 */
import { describe, expect, it } from 'vitest';
import {
  geoVector, project, litFactor, landAt, sampleLandDots, cityDot, spinFacingSun,
  type Vec3,
} from './earth';

const SUN_UP: Vec3 = { x: 0, y: 0, z: 1 }; // 太阳在正前方（经度 0）

describe('地理向量与投影', () => {
  it('经度 0 赤道点在 +Z 轴', () => {
    const v = geoVector(0, 0);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo(0);
    expect(v.z).toBeCloseTo(1);
  });

  it('北极在 +Y，东经 90 在 +X', () => {
    expect(geoVector(90, 0).y).toBeCloseTo(1);
    expect(geoVector(0, 90).x).toBeCloseTo(1);
  });

  it('spin=0 时正前方的点投到球心，且可见', () => {
    const p = project(geoVector(0, 0), 0, 0, 100);
    expect(p.visible).toBe(true);
    expect(p.sx).toBeCloseTo(0);
    expect(p.sy).toBeCloseTo(0);
  });

  it('背面的点不可见', () => {
    // 经度 180 在 -Z，spin=0 时在球背面
    const p = project(geoVector(0, 180), 0, 0, 100);
    expect(p.visible).toBe(false);
  });

  it('spin 把指定经度转到正前方', () => {
    // 北京 ~116°E，spin=116° 时它应在球心
    const spin = 116 * Math.PI / 180;
    const p = project(geoVector(40, 116), spin, 0, 100);
    expect(p.visible).toBe(true);
    expect(p.sx).toBeCloseTo(0, 0);
  });

  it('pitch 把北极倾向观察者（投影 y 上移）', () => {
    const p = project(geoVector(90, 0), 0, 0.3, 100);
    expect(p.sy).toBeLessThan(0); // y 向上为负
  });
});

describe('光照', () => {
  it('太阳正下方的点光照为 1，背面为 0', () => {
    expect(litFactor(geoVector(0, 0), SUN_UP)).toBeCloseTo(1);
    expect(litFactor(geoVector(0, 180), SUN_UP)).toBeCloseTo(0);
  });

  it('晨昏线上的点光照接近 0', () => {
    expect(litFactor(geoVector(0, 90), SUN_UP)).toBeCloseTo(0);
  });

  it('spinFacingSun 让太阳位于正前方', () => {
    const sun = geoVector(0, 45);
    const spin = spinFacingSun(sun);
    const p = project(sun, spin, 0, 100);
    expect(p.sx).toBeCloseTo(0);
    expect(p.visible).toBe(true);
  });
});

describe('陆地掩码采样', () => {
  // 构造一个 4×2 的假 mask：上排全陆地，下排全海洋（alpha=255 / 0）
  const w = 4, h = 2;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let x = 0; x < w; x++) {
    data[(0 * w + x) * 4 + 3] = 255; // y=0 北半球 陆地
    data[(1 * w + x) * 4 + 3] = 0;   // y=1 南半球 海洋
  }

  it('北半球判陆地、南半球判海洋', () => {
    expect(landAt(data, w, h, 60, 0)).toBe(true);
    expect(landAt(data, w, h, -60, 0)).toBe(false);
  });

  it('采样只产出可见的陆地点，且都带光照', () => {
    const dots = sampleLandDots({
      alphaData: data, width: w, height: h, spin: 0, pitch: 0,
      sun: SUN_UP, R: 100, step: 30,
    });
    expect(dots.length).toBeGreaterThan(0);
    for (const d of dots) {
      expect(d.light).toBeGreaterThanOrEqual(0);
      expect(d.light).toBeLessThanOrEqual(1);
      expect(Math.hypot(d.sx, d.sy)).toBeLessThanOrEqual(100.001); // 落在圆内
    }
  });

  it('城市点投影带光照', () => {
    const c = cityDot({ lat: 0, lng: 0, spin: 0, pitch: 0, sun: SUN_UP, R: 100 });
    expect(c.visible).toBe(true);
    expect(c.light).toBeCloseTo(1);
  });
});

/**
 * 太阳直射点（subsolar point）——地球上「此刻太阳正当头」的那一点。
 *
 * 为什么它在 `tz-core` 而不在页面里：
 * 1. 它是**地理事实**，和时区同源（时区本来就是太阳的产物）；
 * 2. 它必须是可测的纯函数——M5-3 要求与 timeanddate.com 比对误差 ≤1°，
 *    这种判据不能靠「截图看着差不多」，要有能跑用例的数字；
 * 3. 页面、组件、地球三处若各算一遍，必然有一处算错。
 *
 * 算法：低精度解析式（NOAA 简化版），只用平黄经 + 中心差一阶项。
 * 实测赤纬误差 < 0.01°（春分/秋分 0.002°、夏至/冬至 0.005°），
 * 比 M5-3 要求的 1° 宽两个数量级。
 *
 * 精度取舍：忽略章动（±0.005°）、光行差（±0.005°）、ΔT（2026 年约 69s ≈ 0.0003°）。
 * 三项合计远小于判据，所以不做——做了也只是给「1° 判据」加无用复杂度。
 */

import type { Instant } from './types';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

export interface SubsolarPoint {
  /** 纬度，度，北正。理论上限 ±23.44°（黄赤交角），不含月球摄动引起的 ±0.005° 抖动 */
  readonly lat: number;
  /** 经度，度，东正，范围 [-180, 180)。这里才是「正午」真正在的地方 */
  readonly lng: number;
}

/** 归一化到 [0, 360) */
function norm360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** 归一化到 [-180, 180) */
function norm180(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/**
 * 距 J2000.0 的天数。
 *
 * 用 UT 而不是 TT：两者差 ΔT ≈ 69s，地球在 69s 内转 0.29°，
 * 而太阳赤经在这段时间只变 0.0001°——对**经度**的影响是 0.29°，
 * 仍在 1° 判据内。若以后要更严，把 ΔT 加进来即可，接口不用改。
 */
function daysSinceJ2000(epochMs: number): number {
  // Unix 纪元 = JD 2440587.5；J2000.0 = JD 2451545.0
  return epochMs / 86_400_000 + 2_440_587.5 - 2_451_545.0;
}

/**
 * 求某时刻太阳直射点。
 *
 * @param at 绝对时刻（毫秒）。传 `nowInstant()` 或任意历史/未来时刻均可。
 */
export function subsolarPoint(at: Instant | number): SubsolarPoint {
  const n = daysSinceJ2000(typeof at === 'number' ? at : Number(at));

  // 太阳平黄经：J2000 时 280.46°，每日 0.9856474°（= 360°/365.2422d）
  const meanLng = norm360(280.46 + 0.9856474 * n);
  // 平近点角：地球轨道偏心率 0.0167 导致黄经相对平黄经有 ±1.915° 的周期摆动
  const meanAnom = norm360(357.528 + 0.9856003 * n) * DEG;

  // 黄经 = 平黄经 + 中心差（一阶 1.915°、二阶 0.020°，三阶 < 0.0005° 舍去）
  const eclipticLng =
    (meanLng + 1.915 * Math.sin(meanAnom) + 0.02 * Math.sin(2 * meanAnom)) * DEG;

  // 黄赤交角：J2000 时 23.439°，每世纪减少 0.013°
  const obliquity = (23.439 - 0.0000004 * n) * DEG;

  // 赤纬：太阳直射点纬度
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLng));

  // 赤经：太阳在赤道坐标系的位置，与恒星时相减得到经度
  const rightAscension = Math.atan2(
    Math.cos(obliquity) * Math.sin(eclipticLng),
    Math.cos(eclipticLng),
  );

  // 格林尼治平恒星时：地球每天相对恒星多转 0.9856°（一年 366.24 圈）
  const gmst = norm360(280.46061837 + 360.98564736629 * n);

  // 直射经度 = 赤经 − 恒星时。这一步的物理含义：
  // 恒星时告诉我「格林尼治此刻对着哪条赤经」，太阳赤经告诉我「太阳在哪条赤经」，
  // 两者之差就是太阳相对格林尼治转过的角度。
  const lng = norm180(rightAscension * RAD - gmst);
  const lat = declination * RAD;

  return { lat, lng };
}

/**
 * 直射点 → 三维单位向量（Y 轴为北极，经度 0 朝 +Z，经度 90° 朝 +X）。
 *
 * 与 `globe.ts` 里 shader 的经纬度反解**必须同源**：
 *   lat = asin(y), lng = atan2(x, z)
 * 这两行和这里是一对逆运算，改一处必须改另一处。
 */
export function subsolarVector(at: Instant | number): readonly [number, number, number] {
  const { lat, lng } = subsolarPoint(at);
  const la = lat * DEG;
  const lo = lng * DEG;
  return [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)];
}

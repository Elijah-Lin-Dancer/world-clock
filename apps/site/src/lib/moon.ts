/**
 * 首页月球：屏幕空间的风格化卫星。
 *
 * 为什么不做真实轨道：真实月球在 60 个地球半径外，按比例放到首页只是一个
 * 亚像素点；而地球占画布高度约 90%，任何大倾角轨道都会被上下边缘裁掉。
 *
 * 所以这里是一条**贴着地球圆盘的浅椭圆**：水平半径按视口钳制，垂直半径只有
 * 倾角的正弦那么大；深度用 `sin(phase)` 表示，正数在地球背后、负数在地球前方。
 * 位置与遮挡都在屏幕空间算，不依赖地球自转，换城市、拖视角都不会让月球跑位。
 */

const DEG = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/** 月面半径 / 地球投影半径。真实比例是 0.27，压缩轨道下会大得离谱。 */
export const MOON_RATIO = 0.062;

/** 轨道半径 / 地球投影半径。贴着大气层外侧。 */
export const MOON_ORBIT_RATIO = 1.62;

/** 轨道倾角：只留一点上下起伏，避免顶到导航或时间卡。 */
export const MOON_INCLINATION_DEG = 4.2;

/** 公转周期（秒）。慢到不抢注意力，又能看出在动。 */
export const MOON_PERIOD_S = 120;

/** reduced motion 下停在右侧圆盘外：静态也像一颗卫星，不会贴在球面上。 */
export const MOON_FIXED_PHASE = 0;

/** 月面直径下限：小于这个值就当噪点，直接不画。 */
export const MIN_MOON_SIZE_PX = 16;

export interface MoonAnchor {
  /** 地球圆心在月球层坐标系里的 x（px） */
  readonly cx: number;
  /** 地球圆心在月球层坐标系里的 y（px） */
  readonly cy: number;
  /** 地球投影半径（px） */
  readonly earthRadius: number;
}

export interface MoonOrbitState {
  /** 轨道水平半径（px） */
  readonly orbitPx: number;
  /** sin(倾角)：垂直半径 = orbitPx * verticalRatio */
  readonly verticalRatio: number;
  /** 当前相位（弧度） */
  readonly phase: number;
}

export interface MoonFrame {
  readonly x: number;
  readonly y: number;
  /** 月面直径（px） */
  readonly size: number;
  /** 画布下层（地球背后 / 圆盘外）的透明度 */
  readonly backOpacity: number;
  /** 画布上层（地球前方）的透明度 */
  readonly frontOpacity: number;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * 轨道半径：先取 1.62R，再按半宽收，收不进 1.16R 就返回 0（这一档不显示月球）。
 *
 * 1.16R 是大气层外缘的保守值；再小就会看起来像月球在地球里面。
 */
export function fitOrbitPx(earthRadius: number, halfWidth: number): number {
  const moonRadius = earthRadius * MOON_RATIO;
  if (moonRadius * 2 < MIN_MOON_SIZE_PX) return 0;
  const max = Math.max(0, halfWidth - moonRadius - 10);
  const desired = earthRadius * MOON_ORBIT_RATIO;
  const orbit = Math.min(desired, max);
  return orbit >= earthRadius * 1.16 ? orbit : 0;
}

/**
 * 算一帧：位置、直径、前后两层透明度。
 *
 * 圆盘外一律走下层（透过 canvas 的透明区显示，会被大气辉光染一点色）；
 * 圆盘内只有「月球在前方」时才走上层，否则被地球挡住。
 */
export function moonFrame(anchor: MoonAnchor, orbit: MoonOrbitState): MoonFrame {
  const { cx, cy, earthRadius } = anchor;
  const x = cx + Math.cos(orbit.phase) * orbit.orbitPx;
  const y = cy + Math.sin(orbit.phase) * orbit.orbitPx * orbit.verticalRatio;
  const dist = Math.hypot(x - cx, y - cy);

  // 1 = 完全在地球圆盘内，0 = 完全在外；边缘留 8% 的过渡带
  const inside = 1 - smoothstep(earthRadius * 0.98, earthRadius * 1.06, dist);
  const behind = Math.sin(orbit.phase) >= 0;

  return {
    x,
    y,
    size: earthRadius * MOON_RATIO * 2,
    backOpacity: 1 - inside,
    frontOpacity: behind ? 0 : inside,
  };
}

/**
 * 太阳在屏幕上的方向 → 月面渐变参数。
 *
 * `dx/dy` 是「地球圆心 → 当前直射点投影」的屏幕向量。返回的 `gradientAngle`
 * 直接给 CSS `linear-gradient()` 用：亮面在太阳那侧，暗面在反方向。
 */
export function moonLight(dx: number, dy: number): {
  gradientAngle: number;
  lightX: number;
  lightY: number;
} {
  if (Math.hypot(dx, dy) < 0.001) {
    return { gradientAngle: 135, lightX: 32, lightY: 28 };
  }

  // CSS 角度：0 = 向上，90 = 向右；屏幕 y 向下，所以 dy 取反
  const cssAngle = Math.atan2(dx, -dy) * RAD2DEG;
  const rad = cssAngle * DEG;

  return {
    gradientAngle: (cssAngle + 180 + 360) % 360,
    lightX: 50 + Math.sin(rad) * 30,
    lightY: 50 - Math.cos(rad) * 30,
  };
}
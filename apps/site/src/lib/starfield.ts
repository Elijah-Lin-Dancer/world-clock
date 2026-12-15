/**
 * 首页星空的构建期生成器。
 *
 * 不引图片、不跑客户端随机：星点坐标在构建时用固定种子算好，内联成
 * `box-shadow`，首屏只多几 KB HTML。三层分别负责「底噪 / 银河带 / 亮星」，
 * 星带内的点按一条斜线加权，避免整屏均匀撒盐。
 */

export interface StarLayerSpec {
  readonly seed: number;
  readonly count: number;
  /** 0–1：落在星带内的比例 */
  readonly band: number;
  /** 透明度范围 */
  readonly alpha: readonly [number, number];
  /** 星点直径范围（px） */
  readonly size: readonly [number, number];
  /** 模糊概率（0–1），模糊只给少量近景星 */
  readonly blur: number;
}

export interface StarPoint {
  /** 0–100，视口宽度的百分比 */
  readonly x: number;
  /** 0–100，视口高度的百分比 */
  readonly y: number;
  /** 星点直径（px） */
  readonly size: number;
  readonly alpha: number;
  /** 模糊半径（px） */
  readonly blur: number;
}

/** mulberry32：比线性同余更均匀，仍然是纯函数、可复现。 */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 星带中线：从左侧低处升到右侧高处。
 *
 * 这条线刻意避开左上标题（x 小、y 大）和底部时间卡（y 接近 1），
 * 星带只从地球两侧的夜空中穿过去。
 */
export function bandY(x: number): number {
  return 0.4 - 0.5 * (x - 0.5);
}

function clamp01(n: number): number {
  return Math.min(0.995, Math.max(0.005, n));
}

/** 生成一层星点；同一 spec 永远得到同一组坐标。 */
export function starPoints(spec: StarLayerSpec): StarPoint[] {
  const rnd = seededRandom(spec.seed);
  const points: StarPoint[] = [];

  for (let i = 0; i < spec.count; i += 1) {
    let x: number;
    let y: number;

    if (rnd() < spec.band) {
      x = 0.03 + rnd() * 0.94;
      // 三个均匀随机数相加近似正态，让星带边缘自然散开
      const spread = (rnd() + rnd() + rnd() - 1.5) * 0.15;
      y = bandY(x) + spread;
    } else {
      x = rnd();
      y = rnd();
    }

    const size = spec.size[0] + rnd() * (spec.size[1] - spec.size[0]);
    const alpha = spec.alpha[0] + rnd() * (spec.alpha[1] - spec.alpha[0]);
    const blur = rnd() < spec.blur ? 0.6 : 0;

    points.push({
      x: clamp01(x) * 100,
      y: clamp01(y) * 100,
      size,
      alpha,
      blur,
    });
  }

  return points;
}

/** 转成可直接写进 `box-shadow` 的字符串。 */
export function starShadows(spec: StarLayerSpec): string {
  return starPoints(spec)
    .map((p) => {
      const spread = Math.max(0, (p.size - 1) / 2);
      return `${p.x.toFixed(2)}vw ${p.y.toFixed(2)}vh ${p.blur.toFixed(1)}px ${spread.toFixed(2)}px rgba(255,255,255,${p.alpha.toFixed(2)})`;
    })
    .join(',');
}

export const STAR_LAYERS = {
  far: {
    seed: 42,
    count: 200,
    band: 0.55,
    alpha: [0.16, 0.42],
    size: [0.7, 1.0],
    blur: 0.12,
  },
  mid: {
    seed: 1337,
    count: 120,
    band: 0.75,
    alpha: [0.32, 0.72],
    size: [0.9, 1.6],
    blur: 0.22,
  },
  near: {
    seed: 20261215,
    count: 22,
    band: 0.45,
    alpha: [0.55, 0.95],
    size: [1.6, 3.0],
    blur: 0.5,
  },
} as const satisfies Record<string, StarLayerSpec>;
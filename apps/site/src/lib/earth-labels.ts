/**
 * 2D 地球页的标签避让（纯函数，无 DOM、无 Canvas）。
 *
 * 问题：`/earth/` 是 Canvas 2D 画的点阵地球，城市标签直接 `fillText`，
 * 309 座 featured 城全部常显 → 叠成一片白噪，页面基本不可读。
 *
 * 与首页 WebGL 地球的处理是同一套思路，但实现不同：
 * - 首页的标签是 DOM 元素，用 `globe-labels.ts` 的矩形避让；
 * - 这一页的标签是画在 canvas 上的字，没有 DOM 盒子可量，只能估一个
 *   「文字宽度 = 字数 × 每字宽」的近似盒子，再做同样的贪心占位。
 *
 * 为什么不在 Canvas 上量文字宽度：`measureText` 要 ctx，而这一层要保持
 * 纯函数可测。中文城市名大部分是 2–4 个字，用 11px 字号估 12px/字，
 * 与实测的误差在 2–3px 内，对避让足够。
 */

export interface EarthLabelItem {
  readonly id: string;
  /** 城市点的屏幕坐标（canvas 内的 CSS px） */
  readonly x: number;
  readonly y: number;
  /** 标签文本（用于估算宽度） */
  readonly text: string;
  /**
   * 实测的文字宽度（px）。
   *
   * 有就用实测的，没有才按字数估。Canvas 2D 有 `measureText`，但它要 ctx，
   * 这一层要保持纯函数可测——所以由调用方量好传进来。
   */
  readonly width?: number;
  /** 越大越先占位 */
  readonly priority: number;
  /** 城市点是否朝向相机 */
  readonly visible: boolean;
  /** 昼面亮度：夜面的标签压暗，但也该优先让位给昼面的 */
  readonly light: number;
}

export interface EarthLabelPlacement {
  /** 是否常显。false = 只留点，不画名字 */
  readonly shown: boolean;
  /**
   * 标签左上角相对城市点的偏移（px）。
   * 未常显的项也给一个偏移，悬停展开时落在同一位置，不会突然跳。
   */
  readonly dx: number;
  readonly dy: number;
}

/** 11px 系统字体的单字宽度估计值（中文/西文混排的折中） */
const CHAR_W = 11;
const LINE_H = 14;
/** 标签与城市点的距离 */
const OFFSET = 6;
/** 标签之间的最小间距（px） */
const GAP = 2;
/** 标签不得盖住的城市点半径（px） */
const KEEP_OUT = 5;

interface Rect { left: number; top: number; right: number; bottom: number }

function rectOf(item: EarthLabelItem, dx: number, dy: number): Rect {
  const w = item.width ?? item.text.length * CHAR_W;
  return { left: item.x + dx, top: item.y + dy, right: item.x + dx + w, bottom: item.y + dy + LINE_H };
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

function overlapsAny(r: Rect, placed: readonly Rect[]): boolean {
  // 带 GAP 的膨胀比较：两个标签贴着放虽然数学上不重叠，视觉上仍是糊的
  return placed.some((p) => overlapArea(r, {
    left: p.left - GAP, top: p.top - GAP, right: p.right + GAP, bottom: p.bottom + GAP,
  }) > 0);
}

/** 标签盒是否盖住了某个城市点 */
function coversPoint(r: Rect, items: readonly EarthLabelItem[], self: string): boolean {
  return items.some((o) => {
    if (o.id === self || !o.visible) return false;
    const dx = Math.max(r.left - o.x, 0, o.x - r.right);
    const dy = Math.max(r.top - o.y, 0, o.y - r.bottom);
    return dx * dx + dy * dy < KEEP_OUT * KEEP_OUT;
  });
}

/**
 * 候选位置：先朝球外，再朝上。
 *
 * 与 `globe-labels.ts` 的 placeOrder 同理——朝外的标签不会盖住球心的
 * 大陆，朝上的符合读图习惯。
 */
function candidates(item: EarthLabelItem, cx: number, cy: number): readonly (readonly [number, number])[] {
  const right = item.x >= cx;
  const up = item.y < cy;
  const w = item.width ?? item.text.length * CHAR_W;
  const r0: readonly [number, number] = [OFFSET, -LINE_H - 2]; // 右上
  const r1: readonly [number, number] = [OFFSET, 2];            // 右下
  const r2: readonly [number, number] = [-w - OFFSET, -LINE_H - 2]; // 左上
  const r3: readonly [number, number] = [-w - OFFSET, 2];       // 左下
  if (right && up) return [r0, r2, r1, r3];
  if (right && !up) return [r1, r3, r0, r2];
  if (!right && up) return [r2, r3, r0, r1];
  return [r3, r2, r1, r0];
}

export interface EarthLabelOptions {
  /** 画布尺寸（CSS px），用于把标签挡在画布外 */
  readonly width: number;
  readonly height: number;
  /**
   * 最多同时常显几个标签。
   *
   * 避让只能防住「标签互相压」，防不住「标签把球压住」。309 座城市即使
   * 互相避让开，也会在球面上铺满文字。缩小看全局时不标城市、放大才逐步
   * 加细节，是地图软件的做法。
   */
  readonly maxShown: number;
  /** 标签不得越出画布的留白（px） */
  readonly margin?: number;
}

/**
 * 贪心占位：优先级高的先占位置，放不下的退回「只留点」。
 *
 * 稳定性：同一帧同一输入必然同一输出（排序键完整且无并列），
 * 否则球自转时标签会在两个位置间来回跳。
 */
export function layoutEarthLabels(
  items: readonly EarthLabelItem[],
  options: EarthLabelOptions,
): Map<string, EarthLabelPlacement> {
  const margin = options.margin ?? 4;
  const out = new Map<string, EarthLabelPlacement>();
  const placed: Rect[] = [];

  const order = [...items].sort(
    (a, b) =>
      b.priority - a.priority ||
      b.light - a.light ||
      a.y - b.y ||
      a.x - b.x ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  const cx = options.width / 2;
  const cy = options.height / 2;
  let shownCount = 0;

  for (const item of order) {
    if (!item.visible) {
      out.set(item.id, { shown: false, dx: OFFSET, dy: -LINE_H - 2 });
      continue;
    }
    const cands = candidates(item, cx, cy);
    const fallback = cands[0];

    if (shownCount >= options.maxShown) {
      out.set(item.id, { shown: false, dx: fallback[0], dy: fallback[1] });
      continue;
    }

    let chosen: readonly [number, number] | null = null;
    for (const [dx, dy] of cands) {
      const r = rectOf(item, dx, dy);
      const oob =
        Math.max(0, margin - r.left) +
        Math.max(0, r.right - (options.width - margin)) +
        Math.max(0, margin - r.top) +
        Math.max(0, r.bottom - (options.height - margin));
      if (oob > 0) continue;
      if (overlapsAny(r, placed)) continue;
      // 不得盖住城市点：否则用户找不到那个城市在哪
      if (coversPoint(r, items, item.id)) continue;
      chosen = [dx, dy];
      break;
    }

    if (chosen === null) {
      out.set(item.id, { shown: false, dx: fallback[0], dy: fallback[1] });
      continue;
    }

    placed.push(rectOf(item, chosen[0], chosen[1]));
    out.set(item.id, { shown: true, dx: chosen[0], dy: chosen[1] });
    shownCount += 1;
  }

  return out;
}
